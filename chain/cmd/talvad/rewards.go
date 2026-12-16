package main

import (
	"encoding/hex"
	abci "github.com/cometbft/cometbft/abci/types"
	pq "github.com/cometbft/cometbft/crypto/mldsa65"
	proto "github.com/cometbft/cometbft/proto/tendermint/types"
	"math/big"
	"sort"
	"time"
)

// All money is integer atlv. The queue stores the eligibility at accrual,
// not at payout. New delegates cannot retroactively claim old tranches.
type stakes map[string]map[string]string
type tranche struct {
	Height    int64
	Weight    stakes
	Remaining string
}
type schedule struct {
	Origin                          int64
	Entitled, Distributed, Unearned string
	Queue                           []tranche
}

func weighted(gross string, weights map[string]string) map[string]string {
	total := new(big.Int)
	var ids []string
	for id, w := range weights {
		total.Add(total, num(w))
		ids = append(ids, id)
	}
	if total.Sign() <= 0 {
		panic("empty weights")
	}
	paid := make(map[string]string)
	rem := make(map[string]*big.Int)
	left := num(gross)
	for id, w := range weights {
		amount, r := new(big.Int).QuoRem(num(mul(gross, w)), total, new(big.Int))
		paid[id] = amount.String()
		rem[id] = r
		left.Sub(left, amount)
	}
	sort.Slice(ids, func(i, j int) bool { a, b := ids[i], ids[j]; c := rem[a].Cmp(rem[b]); return c > 0 || c == 0 && a < b })
	for _, id := range ids[:left.Int64()] {
		paid[id] = add(paid[id], "1")
	}
	return paid
}
func (s *State) eligible(votes []abci.VoteInfo) stakes {
	signed := map[string]bool{}
	for _, v := range votes {
		if v.BlockIdFlag == proto.BlockIDFlagCommit {
			signed[hex.EncodeToString(v.Validator.Address)] = true
		}
	}
	active := stakes{}
	for _, v := range s.Validators {
		pk, e := pq.NewPubKeyFromBytes(fromHex(v.Key))
		must(e)
		if !signed[hex.EncodeToString(pk.Address())] {
			continue
		}
		st := map[string]string{}
		for id, a := range s.Accounts {
			if d := a.Delegations[v.ID]; num(d).Sign() > 0 {
				st[id] = d
			}
		}
		if len(st) > 0 {
			active[v.ID] = st
		}
	}
	return active
}
func (s *State) distribute(amount string, active stakes) {
	power := map[string]string{}
	for op, stakes := range active {
		for _, w := range stakes {
			power[op] = add(power[op], w)
		}
	}
	for op, share := range weighted(amount, power) {
		commission := div(share, "5")
		a := s.Accounts[op]
		a.Rewards = add(a.Rewards, commission)
		for id, payment := range weighted(sub(share, commission), active[op]) {
			m := s.Accounts[id]
			m.Rewards = add(m.Rewards, payment)
		}
	}
}

// Pay only after Comet has delivered a decided commit. Delegations are
// snapshot at the preceding committed height, before this block's transactions.
func (s *State) settle(prev *State, votes []abci.VoteInfo) {
	active := prev.eligible(votes)
	if fees := s.Pool["feePending"]; num(fees).Sign() > 0 {
		s.Pool["feePending"] = "0"
		if len(active) > 0 {
			s.distribute(fees, active)
		} else {
			s.Pool["unearnedFees"] = add(s.Pool["unearnedFees"], fees)
		}
	}
	r := &s.Reserve
	if r.Origin == 0 {
		return
	}
	start := time.Unix(r.Origin, 0).UTC()
	end := start.AddDate(12, 0, 0)
	if end.Month() != start.Month() {
		end = end.AddDate(0, 0, -1)
	}
	duration := end.Unix() - r.Origin
	elapsed := min(duration, max(int64(0), s.Time-r.Origin))
	allocation := div(capAmount, "2")
	scheduled := div(mul(allocation, it(uint64(elapsed))), it(uint64(duration)))
	increment := sub(scheduled, r.Entitled)
	if num(increment).Sign() < 0 {
		panic("nonmonotonic reward clock")
	}
	r.Entitled = scheduled
	if increment != "0" {
		if len(active) == 0 || s.Time-prev.Time > 30 {
			r.Unearned = add(r.Unearned, increment)
		} else {
			r.Queue = append(r.Queue, tranche{s.Height, active, increment})
		}
	}
	budget := div(mul(allocation, "10"), it(uint64(duration)))
	for len(r.Queue) > 0 && budget != "0" {
		t := &r.Queue[0]
		payment := t.Remaining
		if !enough(budget, payment) {
			payment = budget
		}
		s.distribute(payment, t.Weight)
		s.Pool["security"] = sub(s.Pool["security"], payment)
		r.Distributed = add(r.Distributed, payment)
		t.Remaining = sub(t.Remaining, payment)
		budget = sub(budget, payment)
		if t.Remaining == "0" {
			r.Queue = r.Queue[1:]
		}
	}
	pending := "0"
	for _, tr := range r.Queue {
		pending = add(pending, tr.Remaining)
	}
	if add(add(pending, r.Distributed), r.Unearned) != r.Entitled || add(s.Pool["security"], r.Distributed) != allocation {
		panic("reward reconciliation failed")
	}
	s.check()
}
