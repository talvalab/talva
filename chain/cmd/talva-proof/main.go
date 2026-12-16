package main

import (
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"flag"
	"fmt"
	"io"
	"net/http"
	"os"
	"time"

	cmtjson "github.com/cometbft/cometbft/libs/json"
	"github.com/cometbft/cometbft/types"
)

const maxFile = 8 << 20

func bounded(reader io.Reader, limit int64) ([]byte, error) {
	data, err := io.ReadAll(io.LimitReader(reader, limit+1))
	if err != nil {
		return nil, err
	}
	if int64(len(data)) > limit {
		return nil, errors.New("input exceeds limit")
	}
	return data, nil
}

func readFile(name string, limit int64) ([]byte, error) {
	info, err := os.Lstat(name)
	if err != nil {
		return nil, err
	}
	if !info.Mode().IsRegular() || info.Size() > limit {
		return nil, errors.New("expected bounded regular file")
	}
	file, err := os.Open(name)
	if err != nil {
		return nil, err
	}
	defer file.Close()
	return bounded(file, limit)
}

func writeFile(name string, proof *proofFile) error {
	data, err := json.Marshal(proof)
	if err != nil {
		return err
	}
	if len(data) >= maxFile {
		return errors.New("proof exceeds limit")
	}
	out, err := os.OpenFile(name, os.O_CREATE|os.O_WRONLY|os.O_EXCL, 0600)
	if err != nil {
		return err
	}
	_, err = out.Write(append(data, '\n'))
	closeErr := out.Close()
	if err != nil {
		return err
	}
	return closeErr
}

func decodeProof(data []byte) (*proofFile, error) {
	var p proofFile
	if err := json.Unmarshal(data, &p); err != nil {
		return nil, err
	}
	encoded, err := json.Marshal(p)
	if err != nil || !bytes.Equal(bytes.TrimSuffix(data, []byte("\n")), encoded) {
		return nil, errors.New("noncanonical proof file")
	}
	return &p, nil
}

type commitReply struct {
	Header    types.SignedHeader `json:"signed_header"`
	Canonical bool               `json:"canonical"`
}

type blockReply struct {
	ID    types.BlockID `json:"block_id"`
	Block struct {
		Header *types.Header `json:"header"`
		Data   types.Data    `json:"data"`
	} `json:"block"`
}

func fetch(ctx context.Context, client *http.Client, port int, method string, height int64, limit int64, out any) error {
	if port < 1024 || port > 65535 || (method != "block" && method != "commit") {
		return errors.New("unsupported local RPC")
	}
	url := fmt.Sprintf("http://127.0.0.1:%d/%s?height=%d", port, method, height)
	req, err := http.NewRequestWithContext(ctx, http.MethodGet, url, nil)
	if err != nil {
		return err
	}
	res, err := client.Do(req)
	if err != nil {
		return err
	}
	defer res.Body.Close()
	if res.StatusCode != 200 {
		return fmt.Errorf("local RPC returned HTTP %d", res.StatusCode)
	}
	data, err := bounded(res.Body, limit)
	if err != nil {
		return err
	}
	var reply struct {
		Result json.RawMessage
		Error  json.RawMessage
	}
	if json.Unmarshal(data, &reply) != nil || len(reply.Error) != 0 || len(reply.Result) == 0 {
		return fmt.Errorf("local RPC has no %s for height %d", method, height)
	}
	return cmtjson.Unmarshal(reply.Result, out)
}

func collect(port int, pin string, height int64, txID string) (*proofFile, error) {
	txHash, err := decodeHex(txID, 32)
	if err != nil {
		return nil, err
	}
	ctx, cancel := context.WithTimeout(context.Background(), 45*time.Second)
	defer cancel()
	client := &http.Client{
		Transport:     &http.Transport{Proxy: nil, DisableCompression: true, MaxResponseHeaderBytes: 64 << 10},
		CheckRedirect: func(*http.Request, []*http.Request) error { return http.ErrUseLastResponse },
		Timeout:       5 * time.Second,
	}
	defer client.CloseIdleConnections()
	var target blockReply
	if err := fetch(ctx, client, port, "block", height, 5<<20, &target); err != nil {
		return nil, err
	}
	txs := target.Block.Data.Txs
	if target.Block.Header == nil || target.Block.Header.Height != height || len(txs) < 1 || len(txs) > maxTxCount ||
		!bytes.Equal(target.Block.Header.Hash(), target.ID.Hash) || !bytes.Equal(target.Block.Header.DataHash, txs.Hash()) {
		return nil, errors.New("missing or inconsistent block data")
	}
	index := txs.IndexByHash(txHash)
	if index < 0 {
		return nil, errors.New("transaction not in requested block")
	}
	p := &proofFile{Format: version, Genesis: pin, Tx: txs.Proof(index)}
	for _, tx := range txs {
		if len(tx) > maxTxBytes {
			return nil, errors.New("oversized transaction")
		}
		p.Hashes = append(p.Hashes, tx.Hash())
	}
	for h := int64(1); h <= height; h++ {
		var reply commitReply
		if err := fetch(ctx, client, port, "commit", h, 64<<10, &reply); err != nil {
			return nil, err
		}
		if !reply.Canonical {
			return nil, fmt.Errorf("wait for a successor block after height %d", h)
		}
		if reply.Header.Commit == nil || (h == height && !target.ID.Equals(reply.Header.Commit.BlockID)) {
			return nil, errors.New("missing or mismatched commit")
		}
		p.Headers = append(p.Headers, reply.Header)
	}
	return p, nil
}

func run(args []string) (result *report, err error) {
	// CometBFT decoders are also used for untrusted local RPC data. Malformed
	// inputs must produce a failure without a positive report or partial proof.
	defer func() {
		if recover() != nil {
			result = nil
			err = errors.New("invalid CometBFT or proof data")
		}
	}()
	flags := flag.NewFlagSet("talva-proof", flag.ContinueOnError)
	genesis := flags.String("genesis", "", "trusted initializer's genesis.json")
	pin := flags.String("pin", "", "independently recorded SHA-256 of genesis.json")
	height := flags.Int64("height", 0, "transaction block height (1–256)")
	tx := flags.String("tx", "", "expected transaction ID in lowercase hex")
	port := flags.Int("port", 26657, "loopback CometBFT RPC port")
	input := flags.String("in", "", "existing offline proof file")
	output := flags.String("out", "", "write a new verified proof file")
	if err = flags.Parse(args); err != nil {
		return nil, err
	}
	present := make(map[string]bool)
	flags.Visit(func(f *flag.Flag) { present[f.Name] = true })
	if *genesis == "" || flags.NArg() != 0 || *height < 1 || *height > maxHeight ||
		(present["in"] && (*input == "" || present["out"] || present["port"])) || (present["out"] && *output == "") {
		return nil, errors.New("use --genesis FILE --pin HEX --height 1..256 --tx HEX [--port PORT --out NEWFILE | --in FILE]")
	}
	if _, err = decodeHex(*tx, 32); err != nil {
		return nil, fmt.Errorf("transaction ID: %w", err)
	}
	if _, err = decodeHex(*pin, 32); err != nil {
		return nil, fmt.Errorf("genesis SHA-256: %w", err)
	}
	raw, err := readFile(*genesis, 256<<10)
	if err != nil {
		return nil, err
	}
	trust, err := loadAnchor(raw, *pin)
	if err != nil {
		return nil, err
	}
	var proof *proofFile
	if *input != "" {
		data, e := readFile(*input, maxFile)
		if e != nil {
			return nil, e
		}
		proof, err = decodeProof(data)
	} else {
		proof, err = collect(*port, *pin, *height, *tx)
	}
	if err != nil {
		return nil, err
	}
	result, err = trust.verify(proof, *height, *tx)
	if err != nil {
		return nil, err
	}
	if *output != "" {
		if err = writeFile(*output, proof); err != nil {
			return nil, err
		}
	}
	return result, nil
}

func main() {
	result, err := run(os.Args[1:])
	if err == nil {
		err = json.NewEncoder(os.Stdout).Encode(result)
	}
	if err != nil {
		fmt.Fprintln(os.Stderr, "Talva Proof:", err)
		os.Exit(1)
	}
}
