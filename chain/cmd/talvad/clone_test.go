package main

import (
	"bytes"
	"encoding/json"
	"fmt"
	"testing"

	"github.com/ethereum/go-ethereum/common"
)

func legacyClone(s *State) *State {
	var t State
	d := json.NewDecoder(bytes.NewReader(encode(s)))
	d.UseNumber()
	must(d.Decode(&t))
	return &t
}

func TestCloneHasCanonicalRootAndNoMutableAliases(t *testing.T) {
	s, sk := fixture()
	submit(t, s, sk, "register", "", "0", "")
	op := s.Validators[0].ID
	s.Contracts["fixture"] = &Contract{Code: "00", Balance: "0", Storage: map[string]string{"one": "two"}}
	s.Reserve.Queue = []tranche{{Height: 1, Weight: stakes{op: {op: "10"}}, Remaining: "1"}}
	s.Receipts["nested"] = map[string]any{"height": int64(9007199254740993), "logs": []any{map[string]any{"topics": []common.Hash{{1}}, "data": "0x"}}}
	for _, orig := range []*State{s, legacyClone(s), {}, {Accounts: map[string]*Account{}, Validators: []*Validator{}, Receipts: map[string]map[string]any{}}} {
		cloned := orig.clone()
		if !bytes.Equal(encode(orig), encode(cloned)) || !bytes.Equal(legacyClone(orig).root(), cloned.root()) {
			t.Fatal("canonical state differs across snapshots")
		}
	}
	clone := s.clone()
	clone.Accounts[op].Delegations[op] = "999"
	clone.Validators[0].Power = 999
	clone.Contracts["fixture"].Storage["one"] = "changed"
	clone.Reserve.Queue[0].Weight[op][op] = "999"
	clone.Receipts["nested"]["logs"].([]any)[0].(map[string]any)["topics"].([]common.Hash)[0][0] = 9
	if !bytes.Equal(s.root(), legacyClone(s).root()) || s.Accounts[op].Delegations[op] == "999" || s.Validators[0].Power == 999 || s.Contracts["fixture"].Storage["one"] != "two" || s.Reserve.Queue[0].Weight[op][op] != "10" || s.Receipts["nested"]["logs"].([]any)[0].(map[string]any)["topics"].([]common.Hash)[0][0] != 1 {
		t.Fatal("pending snapshot mutated the committed state")
	}
}

func BenchmarkStateClone(b *testing.B) {
	s, _ := fixture()
	for i := 0; i < 2000; i++ {
		key := fmt.Sprintf("%064x", i+100)
		s.Accounts[key] = &Account{ID: key, Handle: handle(key), Nonce: 1, Balance: "10", Delegations: map[string]string{}, Pending: "0", Rewards: "0"}
		s.Receipts[key] = map[string]any{"txId": key, "height": int64(i + 1), "status": "success", "gasUsed": "42000"}
	}
	for _, mode := range []struct {
		name string
		fn   func(*State) *State
	}{{"json-roundtrip", legacyClone}, {"typed", (*State).clone}} {
		b.Run(mode.name, func(b *testing.B) {
			b.ReportAllocs()
			for b.Loop() {
				_ = mode.fn(s)
			}
		})
	}
}
