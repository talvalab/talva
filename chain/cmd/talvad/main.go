package main

import (
	"bytes"
	"context"
	"encoding/hex"
	"encoding/json"
	"flag"
	"fmt"
	cfg "github.com/cometbft/cometbft/config"
	pq "github.com/cometbft/cometbft/crypto/mldsa65"
	"github.com/cometbft/cometbft/libs/log"
	"github.com/cometbft/cometbft/node"
	"github.com/cometbft/cometbft/p2p"
	"github.com/cometbft/cometbft/privval"
	"github.com/cometbft/cometbft/proxy"
	"github.com/cometbft/cometbft/rpc/client/local"
	"github.com/cometbft/cometbft/types"
	"github.com/gofrs/flock"
	"io"
	"net"
	"net/http"
	"os"
	"os/signal"
	"path/filepath"
	"strings"
	"syscall"
	"time"
)

var home, policy string
var offset, index int

func addr(port, i int) string { return fmt.Sprintf("127.0.0.1:%d", port+offset+i*10) }
func config(i int) *cfg.Config {
	c := cfg.DefaultConfig().SetRoot(filepath.Join(home, fmt.Sprintf("node%d", i)))
	c.Moniker = fmt.Sprintf("talva-%d", i)
	c.P2P.ListenAddress = "tcp://" + addr(26656, i)
	c.RPC.ListenAddress = "tcp://" + addr(26657, i)
	c.P2P.PexReactor = false
	c.P2P.AddrBookStrict = false
	c.P2P.AllowDuplicateIP = true
	c.Consensus.TimeoutCommit = time.Second
	c.Mempool.MaxTxBytes = 128000
	c.Mempool.Size = 100
	return c
}
func read(f string) []byte { b, e := os.ReadFile(f); must(e); return b }

const policyHash = "c33ecec1076583f1e7df98e9104c46ed03fb6f0bfdf75066217ae749e68b6628"

type Genesis struct {
	Validators []*Validator
	Policy     string
	Peers      []string
}

func initNet() {
	if hash(bytes.ReplaceAll(read(policy), []byte("\r\n"), []byte("\n"))) != policyHash {
		panic("unexpected TLV policy")
	}
	must(os.MkdirAll(home, 0700))
	must(os.Mkdir(filepath.Join(home, "node0"), 0700))
	params := types.DefaultConsensusParams()
	params.Validator.PubKeyTypes = []string{pq.KeyType}
	params.Block.MaxBytes = 3000000
	params.Block.MaxGas = 20000000
	params.Evidence.MaxBytes = 500000
	g := &types.GenesisDoc{ChainID: network, GenesisTime: time.Now().UTC(), InitialHeight: 1, ConsensusParams: params}
	genesis := Genesis{Policy: policyHash}
	for i := 0; i < 4; i++ {
		c := config(i)
		if i != 0 {
			must(os.Mkdir(c.RootDir, 0700))
		}
		cfg.EnsureRoot(c.RootDir)
		sk, e := pq.GenPrivKey()
		must(e)
		pv := privval.NewFilePV(sk, c.PrivValidatorKeyFile(), c.PrivValidatorStateFile())
		pv.Save()
		nk, e := p2p.LoadOrGenNodeKey(c.NodeKeyFile())
		must(e)
		genesis.Peers = append(genesis.Peers, string(nk.ID()))
		op, e := pq.GenPrivKey()
		must(e)
		must(os.WriteFile(filepath.Join(c.RootDir, "config", "dev-operator.key"), op.Bytes(), 0600))
		pk := op.PubKey().Bytes()
		genesis.Validators = append(genesis.Validators, &Validator{id(pk), hex.EncodeToString(sk.PubKey().Bytes()), hex.EncodeToString(pk), 1000, "1000000000000000000000"})
		g.Validators = append(g.Validators, types.GenesisValidator{Address: sk.PubKey().Address(), PubKey: sk.PubKey(), Power: 1000, Name: c.Moniker})
	}
	g.AppState = encode(genesis)
	must(g.ValidateAndComplete())
	for i := 0; i < 4; i++ {
		must(g.SaveAs(config(i).GenesisFile()))
	}
	fmt.Println(network, hash(read(config(0).GenesisFile())))
}
func initial(g Genesis, genesis string) *State {
	s := &State{Genesis: genesis, Accounts: map[string]*Account{}, Handles: map[string]string{}, Contracts: map[string]*Contract{}, Validators: g.Validators, History: map[int64]string{}, Receipts: map[string]map[string]any{}, Fees: map[string]string{"burn": "0", "rewards": "0", "company": "0", "ecosystem": "0"}, Pool: map[string]string{}}
	for k, p := range map[string]string{"security": "5", "ecosystem": "2", "company": "1", "community": "1", "founder": "1"} {
		s.Pool[k] = mul(div(capAmount, "10"), p)
	}
	for _, v := range g.Validators {
		h := handle(v.ID)
		s.Accounts[v.ID] = &Account{v.ID, h, v.Operator, 1, 1, "0", map[string]string{v.ID: v.Bond}, "0", 0, "0"}
		s.Handles[h] = v.ID
		s.Pool["community"] = sub(s.Pool["community"], v.Bond)
	}
	s.check()
	return s
}
func start() {
	c := config(index)
	lock := flock.New(filepath.Join(c.RootDir, "data", "signer.lock"))
	ok, e := lock.TryLock()
	must(e)
	if !ok {
		panic("validator already active")
	}
	defer lock.Unlock()
	raw := read(c.GenesisFile())
	doc, e := types.GenesisDocFromJSON(raw)
	must(e)
	var g Genesis
	must(json.Unmarshal(doc.AppState, &g))
	if doc.ChainID != network || len(g.Validators) != 4 || len(doc.Validators) != 4 || len(g.Peers) != 4 || g.Policy != policyHash || strings.Join(doc.ConsensusParams.Validator.PubKeyTypes, ",") != pq.KeyType {
		panic("not a PQ development genesis")
	}
	nk, e := p2p.LoadNodeKey(c.NodeKeyFile())
	must(e)
	pv := privval.LoadFilePV(c.PrivValidatorKeyFile(), c.PrivValidatorStateFile())
	pk, e := pv.GetPubKey()
	must(e)
	if !pk.Equals(doc.Validators[index].PubKey) || string(nk.ID()) != g.Peers[index] {
		panic("wrong local key")
	}
	var peers []string
	for j, v := range g.Validators {
		p := doc.Validators[j]
		if p.PubKey.Type() != pq.KeyType || v.Key != hex.EncodeToString(p.PubKey.Bytes()) || p.Power != 1000 || v.Power != 1000 || v.Bond != "1000000000000000000000" || len(fromHex(v.Operator)) != 1952 || v.ID != id(fromHex(v.Operator)) {
			panic("inconsistent genesis")
		}
		if j != index {
			peers = append(peers, g.Peers[j]+"@"+addr(26656, j))
		}
	}
	c.P2P.PersistentPeers = strings.Join(peers, ",")
	app := &App{path: filepath.Join(c.RootDir, "data", "ledger.json"), committed: initial(g, hash(raw))}
	app.committed.Time = doc.GenesisTime.Unix()
	app.committed.Reserve = schedule{Origin: app.committed.Time, Entitled: "0", Distributed: "0", Unearned: "0"}
	if data, e := os.ReadFile(app.path); e == nil {
		var s State
		d := json.NewDecoder(bytes.NewReader(data))
		d.UseNumber()
		must(d.Decode(&s))
		if s.Reserve.Origin != doc.GenesisTime.Unix() || s.Genesis != hash(raw) || !bytes.Equal(data, encode(s)) {
			panic("invalid state")
		}
		s.check()
		app.committed = &s
	} else if !os.IsNotExist(e) {
		panic(e)
	}
	logger := log.NewFilter(log.NewTMLogger(log.NewSyncWriter(os.Stdout)), log.AllowError())
	n, e := node.NewNode(c, pv, nk, proxy.NewLocalClientCreator(app), node.DefaultGenesisDocProviderFunc(c), cfg.DefaultDBProvider, node.DefaultMetricsProvider(c.Instrumentation), logger)
	must(e)
	l, e := net.Listen("tcp", addr(18545, index))
	must(e)
	defer l.Close()
	must(n.Start())
	defer func() { must(n.Stop()); n.Wait() }()
	server := &http.Server{Handler: app.handler(local.New(n)), ReadTimeout: 5 * time.Second, WriteTimeout: 15 * time.Second, IdleTimeout: 30 * time.Second}
	go func() {
		if e := server.Serve(l); e != http.ErrServerClosed {
			panic(e)
		}
	}()
	fmt.Println(network, "app", l.Addr())
	ctx, stop := signal.NotifyContext(context.Background(), os.Interrupt, syscall.SIGTERM)
	defer stop()
	<-ctx.Done()
	server.Close()
}
func (a *App) handler(client *local.Local) http.Handler {
	gate := newAdmission(32, 40, 8, time.Now())
	return http.HandlerFunc(func(w http.ResponseWriter, q *http.Request) {
		w.Header().Set("Content-Type", "application/json")
		w.Header().Set("Cache-Control", "no-store")
		send := func(v any) { w.Write(encode(v)) }
		if q.Host != addr(18545, index) || q.Header.Get("Origin") != "" {
			w.WriteHeader(403)
			send(map[string]string{"error": "loopback only"})
			return
		}
		s := a.current()
		p := q.URL.Path
		if q.Method == "POST" && p == "/v1/tx" && strings.HasPrefix(q.Header.Get("Content-Type"), "application/json") {
			if !gate.take(time.Now()) {
				w.Header().Set("Retry-After", "1")
				w.WriteHeader(429)
				send(map[string]string{"error": "transaction ingress busy"})
				return
			}
			defer gate.done()
			b, e := io.ReadAll(http.MaxBytesReader(w, q.Body, 128000))
			if e == nil {
				r, e := client.BroadcastTxSync(q.Context(), b)
				if e == nil && r.Code == 0 {
					send(map[string]string{"txId": hash(b), "status": "pending"})
					return
				}
			}
			w.WriteHeader(400)
			send(map[string]string{"error": "invalid or duplicate transaction"})
			return
		}
		if q.Method == "GET" {
			switch p {
			case "/v1/status":
				send(map[string]any{"network": network, "chainId": 771811, "genesis": s.Genesis, "height": s.Height, "stateRoot": hex.EncodeToString(s.root()), "supply": sub(capAmount, s.Fees["burn"]), "burned": s.Fees["burn"], "fees": s.Fees, "pools": s.Pool, "distributed": s.Reserve.Distributed, "unearned": s.Reserve.Unearned, "entitled": s.Reserve.Entitled})
				return
			case "/v1/validators":
				send(s.Validators)
				return
			case "/v1/receipts":
				send(s.Receipts)
				return
			}
			if x := s.Accounts[strings.TrimPrefix(p, "/v1/accounts/")]; x != nil {
				send(x)
				return
			}
			if x := s.Receipts[strings.TrimPrefix(p, "/v1/receipts/")]; x != nil {
				send(x)
				return
			}
			if x := s.Contracts[strings.TrimPrefix(p, "/v1/contracts/")]; x != nil {
				send(map[string]string{"code": "0x" + x.Code, "balance": x.Balance})
				return
			}
		}
		w.WriteHeader(404)
		send(map[string]string{"error": "not found"})
	})
}
func main() {
	flag.StringVar(&home, "home", ".data", "isolated devnet root")
	flag.IntVar(&index, "index", 0, "validator 0 to 3")
	flag.IntVar(&offset, "offset", 0, "test port offset")
	flag.StringVar(&policy, "policy", "../economics/policy/tlv.json", "TLV policy file")
	if len(os.Args) < 2 {
		panic("talvad init | start")
	}
	must(flag.CommandLine.Parse(os.Args[2:]))
	if index < 0 || index > 3 || offset < 0 || offset > 30000 || flag.NArg() != 0 {
		panic("invalid options")
	}
	var e error
	home, e = filepath.Abs(home)
	must(e)
	switch os.Args[1] {
	case "init":
		initNet()
	case "start":
		start()
	default:
		panic("only local init and start supported")
	}
}
