package main

import (
	"bytes"
	"encoding/hex"
	"github.com/ethereum/go-ethereum/common"
	"github.com/ethereum/go-ethereum/core/state"
	"github.com/ethereum/go-ethereum/core/tracing"
	"github.com/ethereum/go-ethereum/core/types"
	"github.com/ethereum/go-ethereum/core/vm"
	"github.com/ethereum/go-ethereum/crypto"
	"github.com/ethereum/go-ethereum/params"
	"github.com/holiman/uint256"
	"math/big"
	"strings"
)

func lower(a common.Address) string { return strings.ToLower(a.Hex()) }

type registry struct {
	s      *State
	issuer bool
}

func (reg registry) Name() string {
	if reg.issuer {
		return "TalvaIssuerSignature"
	}
	return "TalvaIsPQAccount"
}
func (reg registry) RequiredGas([]byte) uint64 {
	if reg.issuer {
		return 100000
	}
	return 3000
}
func (reg registry) Run(d []byte) ([]byte, error) {
	out := make([]byte, 32)
	if reg.issuer {
		if len(d) == 3361 {
			a := reg.s.Accounts[reg.s.Handles["0x"+hex.EncodeToString(d[:20])]]
			if a != nil && verify(a.Key, append([]byte("TALVA/issuer/v1\x00"), d[20:52]...), hex.EncodeToString(d[52:])) {
				out[31] = 1
			}
		}
	} else if len(d) == 36 && bytes.Equal(d[:4], crypto.Keccak256([]byte("isPQAccount(address)"))[:4]) && bytes.Equal(d[4:16], make([]byte, 12)) && reg.s.Handles["0x"+hex.EncodeToString(d[16:])] != "" {
		out[31] = 1
	}
	return out, nil
}

// validEVMWriteback checks the exact set of native balances to be replaced.
// Compare final balances, not intermediate hook deltas (subcalls can revert).
// Fees are reserved outside execute; the EVM may neither mint nor burn TLV.
func (s *State) validEVMWriteback(db *state.StateDB, touched map[common.Address]bool, pc vm.PrecompiledContracts) bool {
	var delta big.Int
	for x := range touched {
		h := lower(x)
		c := s.Contracts[h]
		if owner := s.Handles[h]; owner != "" {
			user := s.Accounts[owner]
			if user == nil || user.Handle != h || c != nil || pc[x] != nil || len(db.GetCode(x)) != 0 {
				return false
			}
			delta.Sub(&delta, num(user.Balance))
		} else {
			if db.Exist(x) && (pc[x] != nil || len(db.GetCode(x)) == 0) {
				return false
			}
			if c != nil {
				delta.Sub(&delta, num(c.Balance))
			}
		}
		// Finalised deletions have zero balance; still debit the old balance.
		delta.Add(&delta, db.GetBalance(x).ToBig())
	}
	return delta.Sign() == 0
}

// Reconstruct the bounded development ledger; the EVM is never a second source of TLV.
func (s *State) execute(a *Account, to, v string, data []byte, gas uint64, price string, r map[string]any) uint64 {
	db, e := state.New(types.EmptyRootHash, state.NewDatabaseForTesting())
	must(e)
	for _, user := range s.Accounts {
		x := common.HexToAddress(user.Handle)
		db.SetNonce(x, user.Nonce, 0)
		db.SetBalance(x, uint256.MustFromBig(num(user.Balance)), 0)
	}
	for addr, c := range s.Contracts {
		x := common.HexToAddress(addr)
		db.SetNonce(x, c.Nonce, 0)
		db.SetBalance(x, uint256.MustFromBig(num(c.Balance)), 0)
		db.SetCode(x, fromHex(c.Code), 0)
		for k, v := range c.Storage {
			db.SetState(x, common.HexToHash(k), common.HexToHash(v))
		}
	}
	db.Finalise(params.Rules{})
	touched := map[common.Address]bool{}
	slots := map[common.Address][]common.Hash{}
	hooked := state.NewHookedState(db, &tracing.Hooks{
		OnBalanceChange: func(x common.Address, _, _ *big.Int, _ tracing.BalanceChangeReason) { touched[x] = true },
		OnNonceChange:   func(x common.Address, _, _ uint64) { touched[x] = true },
		OnCodeChange:    func(x common.Address, _ common.Hash, _ []byte, _ common.Hash, _ []byte) { touched[x] = true },
		OnStorageChange: func(x common.Address, k, _, _ common.Hash) { touched[x] = true; slots[x] = append(slots[x], k) },
	})
	cfg := *params.AllDevChainProtocolChanges
	cfg.ChainID = big.NewInt(771811)
	cfg.CancunTime = nil
	cfg.PragueTime = nil
	cfg.OsakaTime = nil
	cfg.BogotaTime = nil
	height := big.NewInt(s.Height)
	rules := cfg.Rules(height, true, uint64(s.Time))
	from := common.HexToAddress(a.Handle)
	dest := common.HexToAddress(to)
	ctx := vm.BlockContext{BlockNumber: height, Time: uint64(s.Time), GasLimit: 20000000, Difficulty: big.NewInt(0), BaseFee: big.NewInt(1), Random: &common.Hash{},
		GetHash:     func(n uint64) common.Hash { return common.HexToHash(s.History[int64(n)]) },
		CanTransfer: func(d vm.StateDB, x common.Address, v *uint256.Int) bool { return !d.GetBalance(x).Lt(v) },
		Transfer: func(d vm.StateDB, x, y common.Address, v *uint256.Int, _ *params.Rules) {
			d.SubBalance(x, v, tracing.BalanceChangeTransfer)
			d.AddBalance(y, v, tracing.BalanceChangeTransfer)
		}}
	ev := vm.NewEVM(ctx, hooked, &cfg, vm.Config{})
	ev.SetTxContext(vm.TxContext{Origin: from, GasPrice: uint256.MustFromBig(num(price))})
	pc := vm.ActivePrecompiledContracts(rules)
	delete(pc, common.HexToAddress("01"))
	pc[common.HexToAddress("0101")] = registry{s, false}
	pc[common.HexToAddress("0102")] = registry{s, true}
	ev.SetPrecompiles(pc)
	var warm []common.Address
	for x := range pc {
		warm = append(warm, x)
	}
	var dst *common.Address
	if to != "" {
		dst = &dest
	}
	db.Prepare(rules, from, common.Address{}, dst, warm, nil)
	value := uint256.MustFromBig(num(v))
	budget := vm.GasBudget{ExecutionGas: gas}
	var out []byte
	if to == "" {
		out, dest, budget, e = ev.Create(from, data, budget, value)
	} else {
		out, budget, e = ev.Call(from, dest, data, budget, value)
	}
	used := gas - budget.ExecutionGas
	if len(out) <= 65536 {
		r["output"] = "0x" + hex.EncodeToString(out)
	}
	if e != nil || len(out) > 65536 {
		r["status"] = "reverted"
		return used
	}
	db.Finalise(rules)
	if !s.validEVMWriteback(db, touched, pc) || (to == "" && len(db.GetCode(dest)) == 0) {
		delete(r, "output")
		r["status"] = "reverted"
		return used
	}
	if to == "" {
		r["contractAddress"] = lower(dest)
	}
	for x := range touched {
		h := lower(x)
		balance := db.GetBalance(x).ToBig().String()
		if user := s.Accounts[s.Handles[h]]; user != nil {
			user.Balance = balance
			continue
		}
		if !db.Exist(x) {
			delete(s.Contracts, h)
			continue
		}
		c := s.Contracts[h]
		if c == nil {
			c = &Contract{Storage: map[string]string{}}
			s.Contracts[h] = c
		}
		c.Nonce = db.GetNonce(x)
		c.Balance = balance
		c.Code = hex.EncodeToString(db.GetCode(x))
		for _, k := range slots[x] {
			val := db.GetState(x, k)
			if val == (common.Hash{}) {
				delete(c.Storage, k.Hex())
			} else {
				c.Storage[k.Hex()] = val.Hex()
			}
		}
	}
	logs := []any{}
	for _, l := range db.Logs() {
		logs = append(logs, map[string]any{"address": lower(l.Address), "topics": l.Topics, "data": "0x" + hex.EncodeToString(l.Data)})
	}
	r["logs"] = logs
	return used
}
