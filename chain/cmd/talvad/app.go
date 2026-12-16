package main

import (
	"context"
	"encoding/hex"
	"fmt"
	abci "github.com/cometbft/cometbft/abci/types"
	ce "github.com/cometbft/cometbft/crypto/encoding"
	pq "github.com/cometbft/cometbft/crypto/mldsa65"
	"os"
	"path/filepath"
	"sync"
)

type App struct {
	abci.BaseApplication
	mu                 sync.RWMutex
	committed, pending *State
	path               string
}

func (a *App) current() *State { a.mu.RLock(); defer a.mu.RUnlock(); return a.committed }
func (a *App) Info(context.Context, *abci.RequestInfo) (*abci.ResponseInfo, error) {
	s := a.current()
	res := &abci.ResponseInfo{LastBlockHeight: s.Height}
	if s.Height > 0 {
		res.LastBlockAppHash = s.root()
	}
	return res, nil
}
func (a *App) CheckTx(_ context.Context, q *abci.RequestCheckTx) (*abci.ResponseCheckTx, error) {
	s := a.current().clone()
	s.Height++
	gas, e := s.apply(q.Tx)
	if e != nil {
		return &abci.ResponseCheckTx{Code: 1, Log: e.Error()}, nil
	}
	return &abci.ResponseCheckTx{GasWanted: int64(gas)}, nil
}
func (a *App) block(txs [][]byte, h, t, limit int64) (*State, [][]byte) {
	s := a.current().clone()
	s.Height = h
	s.Time = t
	var valid [][]byte
	budget := uint64(20000000)
	for _, tx := range txs {
		if len(valid) >= 16 {
			break
		}
		if int64(len(tx)) > limit {
			continue
		}
		next := s.clone()
		gas, e := next.apply(tx)
		if e != nil || gas > budget {
			continue
		}
		s = next
		budget -= gas
		limit -= int64(len(tx))
		valid = append(valid, tx)
	}
	return s, valid
}
func (a *App) PrepareProposal(_ context.Context, q *abci.RequestPrepareProposal) (*abci.ResponsePrepareProposal, error) {
	_, tx := a.block(q.Txs, q.Height, q.Time.Unix(), q.MaxTxBytes)
	return &abci.ResponsePrepareProposal{Txs: tx}, nil
}
func (a *App) ProcessProposal(_ context.Context, q *abci.RequestProcessProposal) (*abci.ResponseProcessProposal, error) {
	_, tx := a.block(q.Txs, q.Height, q.Time.Unix(), 3000000)
	r := &abci.ResponseProcessProposal{Status: abci.ResponseProcessProposal_ACCEPT}
	if len(tx) != len(q.Txs) {
		r.Status = abci.ResponseProcessProposal_REJECT
	}
	return r, nil
}
func (a *App) FinalizeBlock(_ context.Context, q *abci.RequestFinalizeBlock) (*abci.ResponseFinalizeBlock, error) {
	prev := a.current()
	s, tx := a.block(q.Txs, q.Height, q.Time.Unix(), 3000000)
	if len(tx) != len(q.Txs) || q.Height != prev.Height+1 {
		return nil, fmt.Errorf("invalid committed block")
	}
	s.settle(prev, q.DecidedLastCommit.Votes)
	s.History[s.Height] = hex.EncodeToString(q.Hash)
	delete(s.History, s.Height-256)
	r := &abci.ResponseFinalizeBlock{AppHash: s.root()}
	for _, b := range tx {
		gas := int64(u(s.Receipts[hash(b)]["gasUsed"].(string)))
		r.TxResults = append(r.TxResults, &abci.ExecTxResult{GasUsed: gas})
	}
	for j, v := range s.Validators {
		if v.Power != prev.Validators[j].Power {
			pk, e := pq.NewPubKeyFromBytes(fromHex(v.Key))
			must(e)
			key, e := ce.PubKeyToProto(pk)
			must(e)
			r.ValidatorUpdates = append(r.ValidatorUpdates, abci.ValidatorUpdate{PubKey: key, Power: v.Power})
		}
	}
	a.pending = s
	return r, nil
}
func atomicSave(path string, b []byte) error {
	f, e := os.CreateTemp(filepath.Dir(path), ".state-*")
	if e != nil {
		return e
	}
	defer os.Remove(f.Name())
	if _, e = f.Write(b); e == nil {
		e = f.Sync()
	}
	closeErr := f.Close()
	if e != nil {
		return e
	}
	if closeErr != nil {
		return closeErr
	}
	// The file sync above makes its contents durable. The directory entry
	// must also be synced before acknowledging a committed height. A failure
	// after rename is an uncertain on-disk outcome: do not publish the new
	// in-memory state or try to roll back finalized history here.
	dir, e := os.Open(filepath.Dir(path))
	if e != nil {
		return e
	}
	if e = os.Rename(f.Name(), path); e != nil {
		dir.Close()
		return e
	}
	e = dir.Sync()
	closeErr = dir.Close()
	if e != nil {
		return fmt.Errorf("ledger directory sync after rename: %w", e)
	}
	return closeErr
}
func (a *App) Commit(context.Context, *abci.RequestCommit) (*abci.ResponseCommit, error) {
	if a.pending == nil {
		return nil, invalid
	}
	if e := atomicSave(a.path, encode(a.pending)); e != nil {
		return nil, e
	}
	a.mu.Lock()
	a.committed = a.pending
	a.pending = nil
	a.mu.Unlock()
	return &abci.ResponseCommit{}, nil
}
