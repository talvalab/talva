package main

import (
	"bytes"
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"errors"
	pq "github.com/cometbft/cometbft/crypto/mldsa65"
	"github.com/ethereum/go-ethereum/common"
	"github.com/ethereum/go-ethereum/crypto"
	"maps"
	"math/big"
	"slices"
	"strconv"
	"strings"
)

const network = "talva-devnet-1"
const capAmount = "1000000000000000000000000000"

type Account struct {
	ID          string            `json:"id"`
	Handle      string            `json:"handle"`
	Key         string            `json:"publicKey"`
	Version     int               `json:"keyVersion"`
	Nonce       uint64            `json:"nonce,string"`
	Balance     string            `json:"balance"`
	Delegations map[string]string `json:"delegations"`
	Pending     string            `json:"pending"`
	Release     int64             `json:"release"`
	Rewards     string            `json:"rewards"`
}
type Contract struct {
	Code, Balance string
	Nonce         uint64
	Storage       map[string]string
}
type Validator struct {
	ID       string `json:"id"`
	Key      string `json:"consensusKey"`
	Operator string `json:"operatorKey"`
	Power    int64  `json:"power"`
	Bond     string `json:"bond"`
}
type State struct {
	Reserve      schedule
	Genesis      string
	Height, Time int64
	Accounts     map[string]*Account
	Handles      map[string]string
	Validators   []*Validator
	Contracts    map[string]*Contract
	Receipts     map[string]map[string]any
	Fees, Pool   map[string]string
	History      map[int64]string
}

func must(e error) {
	if e != nil {
		panic(e)
	}
}
func encode(v any) []byte    { b, e := json.Marshal(v); must(e); return b }
func hash(b []byte) string   { h := sha256.Sum256(b); return hex.EncodeToString(h[:]) }
func id(b []byte) string     { return hash(append([]byte("TALVA/account/v1\x00"), b...)) }
func handle(i string) string { return "0x" + i[24:] }
func fromHex(v string) []byte {
	b, e := hex.DecodeString(v)
	if e != nil || strings.ToLower(v) != v {
		return nil
	}
	return b
}
func decimal(n string, bits int) bool {
	if len(n) == 0 || len(n) > 78 {
		return false
	}
	v, ok := new(big.Int).SetString(n, 10)
	return ok && v.Sign() >= 0 && v.BitLen() <= bits && v.String() == n
}
func num(v string) *big.Int {
	if v == "" {
		return new(big.Int)
	}
	n, ok := new(big.Int).SetString(v, 10)
	if !ok {
		panic("bad state")
	}
	return n
}
func add(a, b string) string  { return new(big.Int).Add(num(a), num(b)).String() }
func sub(a, b string) string  { return new(big.Int).Sub(num(a), num(b)).String() }
func mul(a, b string) string  { return new(big.Int).Mul(num(a), num(b)).String() }
func div(a, b string) string  { return new(big.Int).Quo(num(a), num(b)).String() }
func it(v uint64) string      { return strconv.FormatUint(v, 10) }
func u(v string) uint64       { return num(v).Uint64() }
func enough(a, b string) bool { return num(a).Cmp(num(b)) >= 0 }

// copyMapValues preserves nil vs empty maps, which have different persisted
// encodings. State snapshots must not share writable balances, storage or receipts.
func copyMapValues[K comparable, V any](src map[K]V, copyValue func(V) V) map[K]V {
	if src == nil {
		return nil
	}
	out := make(map[K]V, len(src))
	for k, v := range src {
		out[k] = copyValue(v)
	}
	return out
}

func copyReceiptValue(v any) any {
	switch x := v.(type) {
	case nil, string, bool, int64, json.Number:
		return x
	case []common.Hash: // Native EVM topics before persisting/reloading.
		return slices.Clone(x)
	case []any:
		out := slices.Clone(x)
		for i := range out {
			out[i] = copyReceiptValue(out[i])
		}
		return out
	case map[string]any:
		return copyMapValues(x, copyReceiptValue)
	default:
		// Keep canonical JSON semantics if a future receipt adds another type.
		var out any
		d := json.NewDecoder(bytes.NewReader(encode(x)))
		d.UseNumber()
		must(d.Decode(&out))
		return out
	}
}

func (s *State) clone() *State {
	t := *s
	t.Accounts = copyMapValues(s.Accounts, func(a *Account) *Account {
		if a == nil {
			return nil
		}
		c := *a
		c.Delegations = maps.Clone(a.Delegations)
		return &c
	})
	t.Handles = maps.Clone(s.Handles)
	t.Fees = maps.Clone(s.Fees)
	t.Pool = maps.Clone(s.Pool)
	t.History = maps.Clone(s.History)
	t.Validators = slices.Clone(s.Validators)
	for i, v := range t.Validators {
		if v != nil {
			c := *v
			t.Validators[i] = &c
		}
	}
	t.Contracts = copyMapValues(s.Contracts, func(v *Contract) *Contract {
		if v == nil {
			return nil
		}
		c := *v
		c.Storage = maps.Clone(v.Storage)
		return &c
	})
	t.Receipts = copyMapValues(s.Receipts, func(v map[string]any) map[string]any {
		return copyMapValues(v, copyReceiptValue)
	})
	t.Reserve.Queue = slices.Clone(s.Reserve.Queue)
	for i := range t.Reserve.Queue {
		t.Reserve.Queue[i].Weight = copyMapValues(s.Reserve.Queue[i].Weight, maps.Clone[map[string]string])
	}
	return &t
}
func (s *State) root() []byte {
	h := sha256.Sum256(encode(s))
	return h[:]
}
func (s *State) check() {
	total := s.Fees["burn"]
	credit := func(v string) {
		if !decimal(v, 256) {
			panic("negative or invalid ledger quantity")
		}
		total = add(total, v)
	}
	for _, a := range s.Accounts {
		credit(a.Balance)
		credit(a.Pending)
		credit(a.Rewards)
		for _, d := range a.Delegations {
			credit(d)
		}
	}
	for _, c := range s.Contracts {
		credit(c.Balance)
	}
	for _, p := range s.Pool {
		credit(p)
	}
	if total != capAmount {
		panic("TLV conservation failure")
	}
}
func (s *State) split(f string) {
	tenth := div(f, "10")
	reward := sub(f, mul(tenth, "3"))
	for _, k := range []string{"company", "ecosystem", "burn"} {
		s.Fees[k] = add(s.Fees[k], tenth)
		if k != "burn" {
			s.Pool[k+"Fees"] = add(s.Pool[k+"Fees"], tenth)
		}
	}
	s.Fees["rewards"] = add(s.Fees["rewards"], reward)
	s.Pool["feePending"] = add(s.Pool["feePending"], reward)
}

var invalid = errors.New("invalid envelope, authorization, nonce, gas or state")

func verify(key string, msg []byte, sig string) bool {
	if len(key) != 3904 || len(sig) != 6618 {
		return false
	}
	pk, e := pq.NewPubKeyFromBytes(fromHex(key))
	return e == nil && pk.VerifySignature(msg, fromHex(sig))
}
func (s *State) sponsor(b []string, limit string) *Account {
	q := strings.Split(b[18], ".")
	if len(q) != 8 || b[5] != "evm-call" || b[13] != "0" || q[0] == b[6] || q[2] != b[11] {
		return nil
	}
	a := s.Accounts[q[0]]
	if a == nil || q[3] != it(a.Nonce) || !decimal(q[6], 64) || u(q[6]) > 10000 {
		return nil
	}
	for _, i := range []int{1, 4, 5} {
		if !decimal(q[i], 256) || q[i] == "0" {
			return nil
		}
	}
	den := mul(q[5], "10000")
	price := div(add(mul(mul(limit, q[4]), add("10000", q[6])), sub(den, "1")), den)
	d := fromHex(b[14])
	if len(d) != 132 || !bytes.Equal(d[:4], crypto.Keccak256([]byte("sponsoredTransfer(address,uint256,address,uint256)"))[:4]) || !bytes.Equal(d[68:100], append(make([]byte, 12), fromHex(a.Handle[2:])...)) || new(big.Int).SetBytes(d[100:]).String() != q[1] || price != q[1] {
		return nil
	}
	quote := append([]string{}, b...)
	quote[18] = strings.Join(q[:7], ".")
	if !verify(a.Key, append([]byte("TALVA/sponsor/v1\x00"), encode(quote)...), q[7]) {
		return nil
	}
	return a
}

// Apply only on a discardable state copy. A failed authorization never commits.
func (s *State) apply(raw []byte) (uint64, error) {
	if len(raw) > 128000 {
		return 0, invalid
	}
	var env []json.RawMessage
	var b []string
	var key, sig string
	if json.Unmarshal(raw, &env) != nil || len(env) != 3 || json.Unmarshal(env[0], &b) != nil || len(b) != 19 || json.Unmarshal(env[1], &key) != nil || json.Unmarshal(env[2], &sig) != nil || !bytes.Equal(raw, encode([]any{b, key, sig})) {
		return 0, invalid
	}
	if len(key) != 3904 || len(sig) != 6618 || b[0] != "talva-tx" || b[1] != "1" || b[2] != network || b[3] != "771811" || b[4] != s.Genesis || b[6] != id(fromHex(key)) || b[7] != handle(b[6]) || b[8] != "ml-dsa-65" || b[9] != "1" || !decimal(b[13], 256) || fromHex(b[14]) == nil {
		return 0, invalid
	}
	for _, i := range []int{10, 11, 15, 16, 17} {
		if !decimal(b[i], 64) {
			return 0, invalid
		}
	}
	gas := uint64(21000 + 4*len(raw))
	maxGas := u(b[15])
	limit := mul(b[15], b[16])
	price := add("1", b[17])
	if maxGas < gas || maxGas > 10000000 || !enough(b[16], price) || u(b[11]) < uint64(s.Height) || u(b[11]) > uint64(s.Height)+1000 || !verify(key, env[0], sig) {
		return 0, invalid
	}
	k, i, h, to, v, data := b[5], b[6], b[7], b[12], b[13], b[14]
	a := s.Accounts[i]
	if k == "register" {
		const gift = "100000000000000000000"
		if a != nil || s.Handles[h] != "" || s.Contracts[h] != nil || !enough(s.Pool["community"], gift) {
			return 0, invalid
		}
		a = &Account{i, h, key, 1, 0, gift, map[string]string{}, "0", 0, "0"}
		s.Accounts[i] = a
		s.Handles[h] = i
		s.Pool["community"] = sub(s.Pool["community"], gift)
	}
	if a == nil || a.Key != key || it(a.Nonce) != b[10] || a.Nonce == ^uint64(0) {
		return 0, invalid
	}
	payer := a
	if b[18] != "" {
		payer = s.sponsor(b, limit)
		if payer == nil || payer.Nonce == ^uint64(0) {
			return 0, invalid
		}
		payer.Nonce++
	}
	if !enough(payer.Balance, limit) {
		return 0, invalid
	}
	payer.Balance = sub(payer.Balance, limit)
	tx := hash(raw)
	r := map[string]any{"txId": tx, "height": s.Height, "status": "success", "sender": i, "to": to, "value": v, "kind": k, "payer": payer.ID}
	switch k {
	case "register", "claim", "withdraw":
		if to != "" || v != "0" || data != "" {
			return 0, invalid
		}
		if k == "claim" {
			a.Balance = add(a.Balance, a.Rewards)
			a.Rewards = "0"
		}
		if k == "withdraw" {
			if s.Time < a.Release || a.Pending == "0" {
				return 0, invalid
			}
			a.Balance = add(a.Balance, a.Pending)
			a.Pending = "0"
		}
	case "transfer":
		dest := s.Accounts[to]
		if dest == nil || v == "0" || data != "" || !enough(a.Balance, v) {
			return 0, invalid
		}
		a.Balance = sub(a.Balance, v)
		dest.Balance = add(dest.Balance, v)
	case "delegate", "undelegate":
		var val *Validator
		for _, x := range s.Validators {
			if x.ID == to {
				val = x
			}
		}
		if val == nil || v == "0" || data != "" {
			return 0, invalid
		}
		if k == "delegate" {
			if !enough(a.Balance, v) {
				return 0, invalid
			}
			a.Balance = sub(a.Balance, v)
			a.Delegations[to] = add(a.Delegations[to], v)
			val.Bond = add(val.Bond, v)
		} else {
			if !enough(a.Delegations[to], v) {
				return 0, invalid
			}
			a.Delegations[to] = sub(a.Delegations[to], v)
			val.Bond = sub(val.Bond, v)
			a.Pending = add(a.Pending, v)
			a.Release = s.Time + 1814400
		}
		val.Power = int64(u(div(val.Bond, "1000000000000000000")))
	case "evm-create", "evm-call":
		if !enough(a.Balance, v) || (k == "evm-create" && (to != "" || len(data) == 0 || len(data) > 98304)) || (k == "evm-call" && s.Contracts[to] == nil) {
			return 0, invalid
		}
		gas += s.execute(a, to, v, fromHex(data), maxGas-gas, price, r)
	default:
		return 0, invalid
	}
	a.Nonce++
	fee := mul(it(gas), price)
	payer.Balance = add(payer.Balance, sub(limit, fee))
	s.split(fee)
	r["fee"] = fee
	r["gasUsed"] = it(gas)
	s.Receipts[tx] = r
	s.check()
	return maxGas, nil
}
