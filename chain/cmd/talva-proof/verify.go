// Talva Proof checks transaction inclusion within a bounded, static devnet
// validator history. It makes no claim about execution or application state.
package main

import (
	"bytes"
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"errors"
	"fmt"
	"time"

	"github.com/cometbft/cometbft/crypto/merkle"
	pq "github.com/cometbft/cometbft/crypto/mldsa65"
	cmtjson "github.com/cometbft/cometbft/libs/json"
	"github.com/cometbft/cometbft/types"
)

const (
	network    = "talva-devnet-1"
	version    = "talva-inclusion/1"
	maxHeight  = 256
	maxTxBytes = 128000
	maxTxCount = 16
)

type anchor struct {
	pin        string
	start      time.Time
	consensus  []byte
	validators *types.ValidatorSet
}

type proofFile struct {
	Format  string               `json:"format"`
	Genesis string               `json:"genesis"`
	Headers []types.SignedHeader `json:"headers"`
	// Sibling transaction digests let us independently bind both position
	// and count without disclosing other signed transaction envelopes.
	Hashes [][]byte      `json:"transactionHashes"`
	Tx     types.TxProof `json:"transaction"`
}

type report struct {
	Scope             string `json:"scope"`
	Network           string `json:"network"`
	Genesis           string `json:"genesis"`
	Height            int64  `json:"height"`
	TxID              string `json:"txId"`
	BlockHash         string `json:"blockHash"`
	DataHash          string `json:"dataHash"`
	Index             int64  `json:"index"`
	Total             int64  `json:"transactions"`
	SignedPower       int64  `json:"signedPower"`
	TotalPower        int64  `json:"totalPower"`
	Included          bool   `json:"included"`
	ExecutionVerified bool   `json:"executionVerified"`
	StateVerified     bool   `json:"stateVerified"`
}

func digest(data []byte) string {
	h := sha256.Sum256(data)
	return hex.EncodeToString(h[:])
}

func decodeHex(s string, size int) ([]byte, error) {
	b, err := hex.DecodeString(s)
	if err != nil || len(b) != size || hex.EncodeToString(b) != s {
		return nil, errors.New("expected lowercase hexadecimal with the correct length")
	}
	return b, nil
}

func loadAnchor(raw []byte, pin string) (*anchor, error) {
	if digest(raw) != pin {
		return nil, errors.New("genesis file SHA-256 differs from trusted pin")
	}
	var doc types.GenesisDoc
	if err := cmtjson.Unmarshal(raw, &doc); err != nil {
		return nil, fmt.Errorf("invalid genesis: %w", err)
	}
	if doc.ChainID != network || doc.InitialHeight != 1 || doc.GenesisTime.IsZero() ||
		len(doc.Validators) != 4 || doc.ConsensusParams == nil ||
		len(doc.ConsensusParams.Validator.PubKeyTypes) != 1 || doc.ConsensusParams.Validator.PubKeyTypes[0] != pq.KeyType {
		return nil, errors.New("expected the four-validator Talva development genesis")
	}
	var app struct {
		Validators []struct {
			Key   string `json:"consensusKey"`
			Power int64  `json:"power"`
		}
	}
	if json.Unmarshal(doc.AppState, &app) != nil || len(app.Validators) != 4 {
		return nil, errors.New("missing application validator identities")
	}
	seen := make(map[string]bool)
	vals := make([]*types.Validator, 0, 4)
	for i, v := range doc.Validators {
		if v.PubKey == nil || v.PubKey.Type() != pq.KeyType || v.Power != 1000 ||
			len(v.PubKey.Bytes()) != pq.PubKeySize || !bytes.Equal(v.Address, v.PubKey.Address()) ||
			app.Validators[i].Power != v.Power || app.Validators[i].Key != hex.EncodeToString(v.PubKey.Bytes()) ||
			seen[string(v.Address)] {
			return nil, fmt.Errorf("invalid, duplicated or non-ML-DSA-65 genesis validator %d", i)
		}
		seen[string(v.Address)] = true
		vals = append(vals, types.NewValidator(v.PubKey, v.Power))
	}
	if err := doc.ValidateAndComplete(); err != nil {
		return nil, err
	}
	return &anchor{pin, doc.GenesisTime, doc.ConsensusParams.Hash(), types.NewValidatorSet(vals)}, nil
}

// The digest refers to the exact signed wire bytes. Check the current account
// identity, transaction domain and signer as well. Sponsor authorization, fees
// and account state are outside this inclusion verifier.
func verifyWire(raw []byte, pin, txID string) error {
	if len(raw) == 0 || len(raw) > maxTxBytes || digest(raw) != txID {
		return errors.New("transaction size or SHA-256 mismatch")
	}
	var envelope []json.RawMessage
	var fields []string
	var key, sig string
	if json.Unmarshal(raw, &envelope) != nil || len(envelope) != 3 ||
		json.Unmarshal(envelope[0], &fields) != nil || len(fields) != 19 ||
		json.Unmarshal(envelope[1], &key) != nil || json.Unmarshal(envelope[2], &sig) != nil {
		return errors.New("invalid transaction envelope")
	}
	canonical, err := json.Marshal([]any{fields, key, sig})
	if err != nil || !bytes.Equal(raw, canonical) || fields[0] != "talva-tx" || fields[1] != "1" ||
		fields[2] != network || fields[3] != "771811" || fields[4] != pin || fields[8] != "ml-dsa-65" || fields[9] != "1" {
		return errors.New("noncanonical transaction or wrong identity domain")
	}
	pub, err := decodeHex(key, pq.PubKeySize)
	if err != nil {
		return err
	}
	account := digest(append([]byte("TALVA/account/v1\x00"), pub...))
	if account != fields[6] || fields[7] != "0x"+account[24:] {
		return errors.New("wrong sender identity")
	}
	signature, err := decodeHex(sig, pq.SignatureSize)
	if err != nil {
		return err
	}
	pk, err := pq.NewPubKeyFromBytes(pub)
	if err != nil || !pk.VerifySignature(envelope[0], signature) {
		return errors.New("invalid transaction signature")
	}
	return nil
}

func (a *anchor) verifyHistory(history []types.SignedHeader) (int64, error) {
	expected := a.validators.Hash()
	var signed int64
	for i, h := range history {
		height := int64(i + 1)
		if err := h.ValidateBasic(network); err != nil {
			return 0, fmt.Errorf("header %d: %w", height, err)
		}
		if h.Height != height || !h.Commit.BlockID.IsComplete() || !a.validators.HasAddress(h.ProposerAddress) ||
			!bytes.Equal(h.ConsensusHash, a.consensus) {
			return 0, fmt.Errorf("incorrect height, block ID, proposer or consensus at %d", height)
		}
		if !bytes.Equal(h.ValidatorsHash, expected) || !bytes.Equal(h.NextValidatorsHash, expected) {
			return 0, fmt.Errorf("unsupported validator membership or voting power change at %d", height)
		}
		if i == 0 {
			if !h.LastBlockID.IsZero() || !h.Time.Equal(a.start) ||
				!bytes.Equal(h.LastCommitHash, (&types.Commit{}).Hash()) {
				return 0, errors.New("first header does not match the pinned genesis")
			}
		} else {
			prev := history[i-1]
			if !h.LastBlockID.Equals(prev.Commit.BlockID) || !bytes.Equal(h.LastCommitHash, prev.Commit.Hash()) || !h.Time.After(prev.Time) {
				return 0, fmt.Errorf("broken header or commit link at %d", height)
			}
		}
		// Full VerifyCommit checks all non-absent signatures, validator order
		// and strict >2/3 voting power for the committed block ID.
		if err := a.validators.VerifyCommit(network, h.Commit.BlockID, height, h.Commit); err != nil {
			return 0, fmt.Errorf("invalid ML-DSA-65 commit at %d: %w", height, err)
		}
		signed = 0
		for j, sig := range h.Commit.Signatures {
			if sig.BlockIDFlag == types.BlockIDFlagCommit {
				signed += a.validators.Validators[j].VotingPower
			}
		}
	}
	return signed, nil
}

func (a *anchor) verify(proof *proofFile, height int64, txID string) (*report, error) {
	if height < 1 || height > maxHeight || int64(len(proof.Headers)) != height ||
		proof.Format != version || proof.Genesis != a.pin {
		return nil, errors.New("wrong proof format, proof length or genesis")
	}
	tx := proof.Tx
	if err := verifyWire(tx.Data, a.pin, txID); err != nil {
		return nil, err
	}
	if n := tx.Proof.Total; n < 1 || n > maxTxCount || n != int64(len(proof.Hashes)) ||
		tx.Proof.Index < 0 || tx.Proof.Index >= n {
		return nil, errors.New("invalid transaction position")
	}
	unique := make(map[string]bool)
	for _, v := range proof.Hashes {
		if len(v) != sha256.Size || unique[string(v)] {
			return nil, errors.New("invalid or duplicate transaction digest")
		}
		unique[string(v)] = true
	}
	if !bytes.Equal(proof.Hashes[tx.Proof.Index], tx.Leaf()) || tx.Proof.ValidateBasic() != nil {
		return nil, errors.New("wrong transaction index, leaf or Merkle path")
	}
	signed, err := a.verifyHistory(proof.Headers)
	if err != nil {
		return nil, err
	}
	target := proof.Headers[height-1]
	if !bytes.Equal(merkle.HashFromByteSlices(proof.Hashes), target.DataHash) {
		return nil, errors.New("transaction list differs from committed data root")
	}
	if err := tx.Validate(target.DataHash); err != nil {
		return nil, err
	}
	return &report{Scope: "devnet-static-transaction-inclusion", Network: network, Genesis: a.pin,
		Height: height, TxID: txID, BlockHash: hex.EncodeToString(target.Header.Hash()),
		DataHash: hex.EncodeToString(target.DataHash), Index: tx.Proof.Index, Total: tx.Proof.Total,
		SignedPower: signed, TotalPower: a.validators.TotalVotingPower(), Included: true}, nil
}
