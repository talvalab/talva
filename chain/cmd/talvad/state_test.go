package main

import (
	"bytes"
	"context"
	"encoding/hex"
	abci "github.com/cometbft/cometbft/abci/types"
	pq "github.com/cometbft/cometbft/crypto/mldsa65"
	"os"
	"path/filepath"
	"strings"
	"testing"
	"time"
)

func fixture() (*State, pq.PrivKey) {
	sk, e := pq.GenPrivKey()
	must(e)
	op, e := pq.GenPrivKey()
	must(e)
	key := op.PubKey().Bytes()
	s := initial(Genesis{Validators: []*Validator{{id(key), hex.EncodeToString(key), hex.EncodeToString(key), 1000, "1000000000000000000000"}}}, hash([]byte("local")))
	s.Height = 1
	s.Time = 1700000000
	return s, sk
}
func wire(s *State, sk pq.PrivKey, k, to, v, d string, mutate ...func([]string)) []byte {
	key := sk.PubKey().Bytes()
	i := id(key)
	nonce := "0"
	if a := s.Accounts[i]; a != nil {
		nonce = it(a.Nonce)
	}
	b := []string{"talva-tx", "1", network, "771811", s.Genesis, k, i, handle(i), "ml-dsa-65", "1", nonce, it(uint64(s.Height + 10)), to, v, d, "5000000", "1", "0", ""}
	for _, m := range mutate {
		m(b)
	}
	sig, e := sk.Sign(encode(b))
	must(e)
	return encode([]any{b, hex.EncodeToString(key), hex.EncodeToString(sig)})
}
func submit(t *testing.T, s *State, sk pq.PrivKey, k, to, v, d string) map[string]any {
	t.Helper()
	raw := wire(s, sk, k, to, v, d)
	if _, e := s.apply(raw); e != nil {
		t.Fatal(e)
	}
	return s.Receipts[hash(raw)]
}
func TestEnvelope(t *testing.T) {
	s, sk := fixture()
	for idx, val := range map[int]string{0: "bad", 1: "2", 2: "wrong-network", 3: "1", 4: strings.Repeat("0", 64), 5: "mint", 6: strings.Repeat("0", 64), 7: "", 8: "ed25519", 9: "2", 10: "1", 11: "0", 12: "self", 13: "00", 14: "xx", 15: "21000", 16: "0", 17: "1", 18: "invalid"} {
		raw := wire(s, sk, "register", "", "0", "", func(b []string) { b[idx] = val })
		if _, e := s.clone().apply(raw); e == nil {
			t.Fatalf("accepted field %d", idx)
		}
	}
	valid := wire(s, sk, "register", "", "0", "")
	broken := bytes.Clone(valid)
	broken[len(broken)-8] ^= 1
	for _, b := range [][]byte{broken, append(valid, ' '), []byte("[]"), []byte("null"), make([]byte, 128001)} {
		if _, e := s.clone().apply(b); e == nil {
			t.Fatal("accepted noncanonical or invalid")
		}
	}
	if _, e := s.apply(valid); e != nil {
		t.Fatal(e)
	}
	if _, e := s.clone().apply(valid); e == nil {
		t.Fatal("replay accepted")
	}
}
func TestGovernedStake(t *testing.T) {
	s, sk := fixture()
	submit(t, s, sk, "register", "", "0", "")
	op := s.Validators[0]
	submit(t, s, sk, "delegate", op.ID, "1000000000000000000", "")
	if op.Power != 1001 {
		t.Fatal("no voting power change")
	}
	submit(t, s, sk, "undelegate", op.ID, "1000000000000000000", "")
	if op.Power != 1000 {
		t.Fatal("wrong voting power")
	}
	if _, e := s.clone().apply(wire(s, sk, "withdraw", "", "0", "")); e == nil {
		t.Fatal("early unbond")
	}
	s.Time += 1814400
	submit(t, s, sk, "withdraw", "", "0", "")
	submit(t, s, sk, "claim", "", "0", "")
	s.check()
}
func TestProposalCommit(t *testing.T) {
	s, sk := fixture()
	a := &App{committed: s, path: filepath.Join(t.TempDir(), "ledger.json")}
	raw := wire(s, sk, "register", "", "0", "")
	ctx := context.Background()
	now := time.Unix(s.Time+1, 0)
	txs := [][]byte{raw, raw}
	r, e := a.ProcessProposal(ctx, &abci.RequestProcessProposal{Txs: txs, Height: 2, Time: now})
	if e != nil || r.Status != abci.ResponseProcessProposal_REJECT {
		t.Fatal("replay in proposal")
	}
	p, e := a.PrepareProposal(ctx, &abci.RequestPrepareProposal{Txs: txs, Height: 2, Time: now, MaxTxBytes: 3000000})
	if e != nil || len(p.Txs) != 1 {
		t.Fatal("prepare")
	}
	f, e := a.FinalizeBlock(ctx, &abci.RequestFinalizeBlock{Txs: p.Txs, Height: 2, Time: now})
	if e != nil || a.current().Height != 1 {
		t.Fatal("staged state visible")
	}
	_, e = a.Commit(ctx, nil)
	must(e)
	b, e := os.ReadFile(a.path)
	must(e)
	if hash(b) != hex.EncodeToString(f.AppHash) || a.current().Height != 2 {
		t.Fatal("durable state")
	}
}
func TestEVMStorageAndRevert(t *testing.T) {
	s, sk := fixture()
	submit(t, s, sk, "register", "", "0", "")
	// Deploy a tiny runtime which increments slot zero and returns it.
	runtime := "6000546001018060005560005260206000f3"
	deploy := submit(t, s, sk, "evm-create", "", "0", "6012600c60003960126000f3"+runtime)
	if deploy["status"] != "success" {
		t.Fatalf("deploy: %v", deploy)
	}
	addr := deploy["contractAddress"].(string)
	for i := 1; i <= 2; i++ {
		r := submit(t, s, sk, "evm-call", addr, "1", "")
		if r["output"] != "0x"+strings.Repeat("0", 63)+it(uint64(i)) {
			t.Fatalf("storage: %v", r)
		}
	}
	if s.Contracts[addr].Balance != "2" {
		t.Fatal("contract value mismatch")
	}
	bad := submit(t, s, sk, "evm-create", "", "0", "6005600c60003960056000f360006000fd")
	user := s.Accounts[id(sk.PubKey().Bytes())]
	before, n := user.Balance, user.Nonce
	r := submit(t, s, sk, "evm-call", bad["contractAddress"].(string), "100", "")
	if r["status"] != "reverted" || user.Nonce != n+1 || sub(before, r["fee"].(string)) != user.Balance {
		t.Fatal("revert was not atomic")
	}
}
func FuzzEnvelope(f *testing.F) {
	s, sk := fixture()
	f.Add(wire(s, sk, "register", "", "0", ""))
	f.Add([]byte("[]"))
	f.Fuzz(func(t *testing.T, b []byte) {
		x := s.clone()
		if _, e := x.apply(b); e == nil {
			x.check()
		}
	})
}
func TestReserveBoundedAndEligible(t *testing.T) {
	s, _ := fixture()
	s.Reserve = schedule{Origin: s.Time, Distributed: "0", Unearned: "0", Entitled: "0"}
	pk, e := pq.NewPubKeyFromBytes(fromHex(s.Validators[0].Key))
	must(e)
	votes := []abci.VoteInfo{{Validator: abci.Validator{Address: pk.Address()}, BlockIdFlag: 2}}
	next := s.clone()
	next.Time += 20
	next.Height++
	next.settle(s, votes)
	if len(next.Reserve.Queue) != 1 || next.Reserve.Distributed == "0" || next.Reserve.Distributed != next.Accounts[s.Validators[0].ID].Rewards {
		t.Fatal("missing backlog or reward")
	}
	last := next.clone()
	last.Time += 31
	last.Height++
	last.settle(next, nil)
	if last.Reserve.Unearned == "0" || last.Reserve.Distributed == next.Reserve.Distributed {
		t.Fatal("gap or frozen entitlement not handled")
	}
	if weighted("2", map[string]string{"z": "1", "b": "1", "a": "1"})["z"] != "0" {
		t.Fatal("wrong residual allocation")
	}
}
