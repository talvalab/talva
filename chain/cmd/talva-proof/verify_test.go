package main

import (
	"bytes"
	"encoding/hex"
	"encoding/json"
	"fmt"
	"testing"
	"time"

	pq "github.com/cometbft/cometbft/crypto/mldsa65"
	cmtjson "github.com/cometbft/cometbft/libs/json"
	"github.com/cometbft/cometbft/types"
	cmtversion "github.com/cometbft/cometbft/version"
)

// A synthetic chain with fresh validator and sender keys for each test. This
// exercises the cryptography independently of any local node or operator files.
type fixture struct {
	*anchor
	genesis []byte
	keys    map[string]pq.PrivKey
	txs     types.Txs
	txID    string
	proof   *proofFile
}

func check(t *testing.T, err error) {
	t.Helper()
	if err != nil {
		t.Fatal(err)
	}
}

func encode(t *testing.T, value any) []byte {
	t.Helper()
	b, err := json.Marshal(value)
	check(t, err)
	return b
}

func makeTx(t *testing.T, pin string) types.Tx {
	t.Helper()
	key, err := pq.GenPrivKey()
	check(t, err)
	pub := key.PubKey().Bytes()
	id := digest(append([]byte("TALVA/account/v1\x00"), pub...))
	fields := []string{"talva-tx", "1", network, "771811", pin, "register", id, "0x" + id[24:], "ml-dsa-65", "1", "0", "90", "", "0", "", "100000", "1", "0", ""}
	sig, err := key.Sign(encode(t, fields))
	check(t, err)
	return encode(t, []any{fields, hex.EncodeToString(pub), hex.EncodeToString(sig)})
}

func makeFixture(t *testing.T) *fixture {
	t.Helper()
	f := &fixture{keys: make(map[string]pq.PrivKey)}
	doc := types.GenesisDoc{
		GenesisTime: time.Unix(1700000000, 0).UTC(), InitialHeight: 1, ChainID: network,
		ConsensusParams: types.DefaultConsensusParams(),
	}
	doc.ConsensusParams.Validator.PubKeyTypes = []string{pq.KeyType}
	var entries []map[string]any
	for i := 0; i < 4; i++ {
		key, err := pq.GenPrivKey()
		check(t, err)
		pub := key.PubKey()
		f.keys[string(pub.Address())] = key
		doc.Validators = append(doc.Validators, types.GenesisValidator{PubKey: pub, Address: pub.Address(), Power: 1000, Name: fmt.Sprint(i)})
		entries = append(entries, map[string]any{"consensusKey": hex.EncodeToString(pub.Bytes()), "power": 1000})
	}
	doc.AppState = encode(t, map[string]any{"Validators": entries})
	raw, err := cmtjson.MarshalIndent(&doc, "", "  ")
	check(t, err)
	f.genesis = raw
	f.anchor, err = loadAnchor(raw, digest(raw))
	check(t, err)
	f.txs = types.Txs{makeTx(t, f.pin), makeTx(t, f.pin), makeTx(t, f.pin)}
	f.txID = digest(f.txs[1])
	f.proof = &proofFile{Format: version, Genesis: f.pin, Tx: f.txs.Proof(1)}
	for _, tx := range f.txs {
		f.proof.Hashes = append(f.proof.Hashes, tx.Hash())
	}
	for height := int64(1); height <= 2; height++ {
		h := &types.Header{
			ChainID: network, Height: height, Time: f.start.Add(time.Duration(height-1) * time.Second),
			ValidatorsHash: f.validators.Hash(), NextValidatorsHash: f.validators.Hash(),
			ConsensusHash: f.consensus, ProposerAddress: f.validators.Validators[0].Address,
			DataHash: types.Txs{}.Hash(), LastCommitHash: (&types.Commit{}).Hash(),
		}
		h.Version.Block = cmtversion.BlockProtocol
		if height == 2 {
			previous := f.proof.Headers[0].Commit
			h.LastBlockID = previous.BlockID
			h.LastCommitHash = previous.Hash()
			h.DataHash = f.txs.Hash()
		}
		f.proof.Headers = append(f.proof.Headers, f.sign(t, h))
	}
	return f
}

func (f *fixture) sign(t *testing.T, h *types.Header) types.SignedHeader {
	t.Helper()
	commit := &types.Commit{
		Height: h.Height, BlockID: types.BlockID{
			Hash: h.Hash(), PartSetHeader: types.PartSetHeader{Total: 1, Hash: bytes.Repeat([]byte{42}, 32)},
		},
		Signatures: make([]types.CommitSig, len(f.validators.Validators)),
	}
	for i, val := range f.validators.Validators {
		commit.Signatures[i] = types.CommitSig{BlockIDFlag: types.BlockIDFlagCommit, ValidatorAddress: val.Address, Timestamp: h.Time.Add(time.Millisecond)}
		sig, err := f.keys[string(val.Address)].Sign(commit.VoteSignBytes(network, int32(i)))
		check(t, err)
		commit.Signatures[i].Signature = sig
	}
	return types.SignedHeader{Header: h, Commit: commit}
}

func TestVotingPowerAndReportScope(t *testing.T) {
	f := makeFixture(t)
	for n := 4; n >= 2; n-- {
		if n < 4 {
			f.proof.Headers[1].Commit.Signatures[n] = types.NewCommitSigAbsent()
		}
		r, err := f.verify(f.proof, 2, f.txID)
		if n == 2 {
			if err == nil || r != nil {
				t.Fatal("accepted 2 of 4 validators")
			}
			continue
		}
		check(t, err)
		if !r.Included || r.ExecutionVerified || r.StateVerified || r.Height != 2 || r.Index != 1 || r.Total != 3 ||
			r.SignedPower != int64(n)*1000 || r.TotalPower != 4000 || r.TxID != f.txID || r.Genesis != f.pin ||
			r.DataHash != hex.EncodeToString(f.txs.Hash()) || r.BlockHash != hex.EncodeToString(f.proof.Headers[1].Header.Hash()) {
			t.Fatalf("unexpected report %+v", r)
		}
	}
}

func TestGenesisTrust(t *testing.T) {
	f := makeFixture(t)
	if _, err := loadAnchor(append(f.genesis, '\n'), f.pin); err == nil {
		t.Fatal("ignored file pin")
	}
	for name, modify := range map[string]func(*types.GenesisDoc){
		"other chain":          func(d *types.GenesisDoc) { d.ChainID = "different" },
		"other height":         func(d *types.GenesisDoc) { d.InitialHeight = 2 },
		"other power":          func(d *types.GenesisDoc) { d.Validators[1].Power = 2000 },
		"duplicate":            func(d *types.GenesisDoc) { d.Validators[1] = d.Validators[0] },
		"unsupported key type": func(d *types.GenesisDoc) { d.ConsensusParams.Validator.PubKeyTypes = []string{"other"} },
		"app mismatch":         func(d *types.GenesisDoc) { d.Validators[1], d.Validators[2] = d.Validators[2], d.Validators[1] },
	} {
		t.Run(name, func(t *testing.T) {
			var d types.GenesisDoc
			check(t, cmtjson.Unmarshal(f.genesis, &d))
			modify(&d)
			raw, err := cmtjson.Marshal(&d)
			check(t, err)
			if _, err = loadAnchor(raw, digest(raw)); err == nil {
				t.Fatal("accepted malformed genesis")
			}
		})
	}
}

func TestSignedHeaderConstraints(t *testing.T) {
	f := makeFixture(t)
	raw := encode(t, f.proof)
	for name, modify := range map[string]func(*types.Header){
		"wrong chain":                func(h *types.Header) { h.ChainID = "different" },
		"unexpected height":          func(h *types.Header) { h.Height++ },
		"other validators":           func(h *types.Header) { h.ValidatorsHash[0] ^= 1 },
		"power change at next block": func(h *types.Header) { h.NextValidatorsHash[0] ^= 1 },
		"consensus mismatch":         func(h *types.Header) { h.ConsensusHash[0] ^= 1 },
		"unknown proposer":           func(h *types.Header) { h.ProposerAddress[0] ^= 1 },
		"disconnect parent":          func(h *types.Header) { h.LastBlockID.Hash[0] ^= 1 },
		"disconnect commit":          func(h *types.Header) { h.LastCommitHash[0] ^= 1 },
		"nonincreasing time":         func(h *types.Header) { h.Time = f.start },
		"wrong transaction root":     func(h *types.Header) { h.DataHash[0] ^= 1 },
	} {
		t.Run(name, func(t *testing.T) {
			p, err := decodeProof(raw)
			check(t, err)
			modify(p.Headers[1].Header)
			// A valid quorum must not override genesis or chain constraints.
			p.Headers[1] = f.sign(t, p.Headers[1].Header)
			if _, err = f.verify(p, 2, f.txID); err == nil {
				t.Fatal("accepted incompatible signed header")
			}
		})
	}
}

func TestRejectAlteredProof(t *testing.T) {
	f := makeFixture(t)
	raw := encode(t, f.proof)
	for name, modify := range map[string]func(*proofFile){
		"format":               func(p *proofFile) { p.Format = "old" },
		"genesis":              func(p *proofFile) { p.Genesis = digest(nil) },
		"missing parent":       func(p *proofFile) { p.Headers = p.Headers[1:] },
		"missing header":       func(p *proofFile) { p.Headers[1].Header = nil },
		"missing commit":       func(p *proofFile) { p.Headers[0].Commit = nil },
		"wrong header":         func(p *proofFile) { p.Headers[1].AppHash = []byte{1} },
		"wrong commit":         func(p *proofFile) { p.Headers[1].Commit.BlockID.Hash[0] ^= 1 },
		"bad parent signature": func(p *proofFile) { p.Headers[0].Commit.Signatures[0].Signature[0] ^= 1 },
		"bad fourth signature": func(p *proofFile) { p.Headers[1].Commit.Signatures[3].Signature[0] ^= 1 },
		"duplicate signer":     func(p *proofFile) { s := p.Headers[1].Commit.Signatures; s[3] = s[0] },
		"data":                 func(p *proofFile) { p.Tx.Data[0] ^= 1 },
		"wrong index":          func(p *proofFile) { p.Tx.Proof.Index = 0 },
		"negative index":       func(p *proofFile) { p.Tx.Proof.Index = -1 },
		"bad total":            func(p *proofFile) { p.Tx.Proof.Total++ },
		"wrong sibling":        func(p *proofFile) { p.Hashes[0][0] ^= 1 },
		"duplicate":            func(p *proofFile) { p.Hashes[0] = p.Hashes[1] },
		"bad path":             func(p *proofFile) { p.Tx.Proof.Aunts[0][0] ^= 1 },
		"bad leaf":             func(p *proofFile) { p.Tx.Proof.LeafHash[0] ^= 1 },
		"wrong root":           func(p *proofFile) { p.Tx.RootHash[0] ^= 1 },
	} {
		t.Run(name, func(t *testing.T) {
			p, err := decodeProof(raw)
			check(t, err)
			modify(p)
			if got, err := f.verify(p, 2, f.txID); err == nil || got != nil {
				t.Fatal("accepted altered proof")
			}
		})
	}
}

func TestWrongSenderOrTransactionDomain(t *testing.T) {
	f := makeFixture(t)
	raw := f.txs[1]
	check(t, verifyWire(raw, f.pin, f.txID))
	for name, modify := range map[string]func([]any){
		"chain":          func(tx []any) { tx[0].([]any)[2] = "other" },
		"genesis":        func(tx []any) { tx[0].([]any)[4] = digest(nil) },
		"account":        func(tx []any) { tx[0].([]any)[6] = digest(nil) },
		"scheme":         func(tx []any) { tx[0].([]any)[8] = "other" },
		"signed message": func(tx []any) { tx[0].([]any)[10] = "1" },
		"signature":      func(tx []any) { tx[2] = hex.EncodeToString(make([]byte, pq.SignatureSize)) },
	} {
		t.Run(name, func(t *testing.T) {
			var tx []any
			check(t, json.Unmarshal(raw, &tx))
			modify(tx)
			b := encode(t, tx)
			if verifyWire(b, f.pin, digest(b)) == nil {
				t.Fatal("accepted altered wire")
			}
		})
	}
	padded := append([]byte(" "), raw...)
	if verifyWire(padded, f.pin, digest(padded)) == nil {
		t.Fatal("accepted noncanonical wire")
	}
}
