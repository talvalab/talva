package main

import (
	"bytes"
	"testing"

	"github.com/ethereum/go-ethereum/common"
	"github.com/ethereum/go-ethereum/core/state"
	"github.com/ethereum/go-ethereum/core/types"
	"github.com/holiman/uint256"
)

// Synthetic final balances exercise the adapter independently of EVM opcodes.
func TestEVMWritebackParity(t *testing.T) {
	user := common.HexToAddress("0x110001")
	old := common.HexToAddress("0x220002")
	fresh := common.HexToAddress("0x330003")
	const large = "100000000000000000000"
	s := &State{
		Accounts:  map[string]*Account{"u": {Handle: lower(user), Balance: large}},
		Handles:   map[string]string{lower(user): "u"},
		Contracts: map[string]*Contract{lower(old): {Balance: "9"}},
	}
	before := s.root()
	for _, tc := range []struct {
		name, userFinal, oldFinal, freshFinal string
		ok                                    bool
	}{
		{"unchanged", large, "9", "", true},
		{"split", sub(large, "8"), "12", "5", true},
		{"closed and settled", add(large, "9"), "", "", true},
		{"short one unit", sub(large, "1"), "9", "", false},
		{"extra unit", large, "9", "1", false},
		{"unbalanced closing", large, "", "", false},
	} {
		t.Run(tc.name, func(t *testing.T) {
			db, err := state.New(types.EmptyRootHash, state.NewDatabaseForTesting())
			if err != nil {
				t.Fatal(err)
			}
			touched := map[common.Address]bool{user: true, old: true, fresh: true}
			db.SetBalance(user, uint256.MustFromBig(num(tc.userFinal)), 0)
			for x, balance := range map[common.Address]string{old: tc.oldFinal, fresh: tc.freshFinal} {
				if balance != "" {
					db.SetBalance(x, uint256.MustFromBig(num(balance)), 0)
					db.SetCode(x, []byte{0}, 0)
				}
			}
			if ok := s.validEVMWriteback(db, touched, nil); ok != tc.ok {
				t.Fatalf("writeback valid=%t, want %t", ok, tc.ok)
			}
			if !bytes.Equal(s.root(), before) {
				t.Fatal("validation changed canonical state")
			}
		})
	}
}
