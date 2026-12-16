"""Build a local-only evidence index. Product release approvals stay independent."""
from datetime import datetime, timezone
from html import escape
from pathlib import Path
import base64
import hashlib
import json
import re

ROOT=Path(__file__).resolve().parents[1]


def collect(out,pin):
    if not re.fullmatch("[0-9a-f]{64}",pin):
        raise ValueError("Missing trusted local genesis")
    def read(name):
        return json.loads((out/(name+'.json')).read_text(encoding='utf8'))
    checks=read("checks")
    required=set(json.loads((ROOT/"scripts/required-suites.json").read_text(encoding='utf8')))
    files=checks["files"]
    if (checks["checks"]!="passed" or checks["native_wallet_included"] is not True or checks["production_ready"] is not False
          or not required or not required.issubset(files) or any(type(n)!=int or n<1 for n in files.values())
          or checks["node_tests"]!=sum(files.values())):
        raise ValueError("Missing or inconsistent checks")
    network,wallet,proof,finance,work,bench,earn=map(read,["network","wallet","proof","finance","work","bench","earn"])
    mobile,inclusion=map(read,["mobile","inclusion"])
    records=[network,wallet,proof,work,bench,earn,mobile]
    if inclusion["genesis"]!=pin or any(rec.get("genesis")!=pin or rec["network"]!="talva-devnet-1" for rec in records):
        raise ValueError("Mismatched session")
    bridge,auto,clock,usd,vault=map(read,["bridge","automation","automation-clock","usd","vault"])
    ids=finance["ids"]
    def valid_tx(value):
        return isinstance(value,str) and re.fullmatch("[0-9a-f]{64}",value)
    if not all(map(valid_tx,ids.values())) or len(set(ids.values()))!=len(ids):
        raise ValueError("Invalid or duplicated finance receipts")
    recipients=work["payment"]["recipients"]
    shares={r["address"]:r["accepted"] for r in work["checked"]}
    price=9*10**18
    total=sum(shares.values())
    if (total<=0 or len(shares)!=3 or {r["address"] for r in recipients}!=set(shares)
        or any(type(r["accepted"])!=int or r["accepted"]<=0 or r["accepted"]!=r["matched"] for r in work["checked"])
        or any(abs(int(r["atlv"])*total-price*shares[r["address"]])>=total for r in recipients)
        or int(work["payment"]["senderDebitAtlv"])!=price+int(work["payment"]["feeAtlv"])):
        raise ValueError("Work allocation or fee mismatch")
    rows=[]
    def checked(label,mode,passed,detail,boundary):
        if not passed:
            raise ValueError("Incomplete local evidence for "+label)
        rows.append(dict(product=label,mode=mode,detail=detail,limits=boundary))

    checked("Talva Network","Devnet",network["canonicalObservations"]==4 and network["transferred_atlv"]=="250000000000000000" and
        network["replay_http"]==network["classical_signature_http"]==400,
        "Four validators observed 0.25 TLV. Replay and classical signatures were rejected.",
        "One host, fixed initial operator set.")
    checked("TalvaScan","Devnet",all(wallet[k]["scanBalances"] and wallet[k]["scanReceipt"] and wallet[k]["scanBlock"]
        for k in ["direct","detached"]),"Checked accounts, blocks and receipts against both wallet transfers.",
        "The HTTP view relies on the configured local node.")
    checked("Talva Wallet","Devnet",wallet["cancelled"] is True and mobile["matchingNodes"]==4
        and mobile["address"]==recipients[0]["address"] and int(mobile["atlv"])>0
        and wallet["direct"]["replayHTTP"]==wallet["detached"]["replayHTTP"]==400
        and wallet["direct"]["atlv"]=="123000000000000000" and wallet["detached"]["atlv"]=="125000000000000001"
        and wallet["offlineBeforeReconnection"]=="signed-unsettled"
        and wallet["afterReconnection"]=="node-observed" and wallet["direct"]["validators"]==wallet["detached"]["validators"]==4,
        "Native approval, cancellation and disconnected signing passed. The mobile balance matched all four nodes.",
        "Native POSIX terminal. Settlement required reconnection. The mobile web app is read-only.")
    checked("Talva Pay","Devnet",work==read("work-status") and len(work["checked"])==3 and work["verifiedNodes"]==4
        and work["payment"]["principalTLV"]=="9" and len(work["payment"]["recipients"])==3
        and sum(int(x["atlv"]) for x in work["payment"]["recipients"])==9*10**18,
        "9 test TLV to three workers for "+str(total)+" accepted shares in one call. Payout fee "+work["payment"]["feeAtlv"]+" atlv.",
        "Registration and deployment cost extra. Existing test grants fund the work.")
    if finance["verifiedNodes"]!=4 or finance["receipts"]!=39 or finance["reverts"]!=3:
        raise ValueError("Missing finance evidence")
    checked("Talva Swap","Devnet",ids["buy"] and ids["sell"] and ids["exit"] and ids["rejectedSwap"],
        "Bought, sold and exited the pool. A minimum-output violation reverted.","Experimental pool with a test asset.")
    checked("Talva Market","Simulation",files["apps/market/market.test.mjs"] and files["services/market/engine.test.mjs"]
        and files["contracts/tests/market-otc.test.mjs"],"Paper order matching and an isolated OTC contract exercised.",
        "No real assets, custody or liquidity.")
    checked("Talva Lend","Devnet",ids["repayment"],"Loan funded and repaid with a test token.",
        "Bilateral lending terms only. No production credit or oracle policy.")
    checked("Talva Earn","Devnet",earn["matchingValidators"]==4 and int(earn["claimedAtlv"])>0 and
        earn["earlyWithdrawalHTTP"]==400 and earn["unbondSeconds"]==1814400,
        "Delegated, requested unbonding and claimed "+earn["claimedTLV"]+" test TLV before claim fees.",
        "The 21-day withdrawal was tested at maturity with a simulated clock only.")
    checked("Talva Bridge","Simulation",bridge["executionAvailable"] is False and bridge["duplicateReleaseDenied"]
        and bridge["duplicateMintDenied"] and bridge["pausedReleaseDenied"],
        "Lock, mint, burn, release and replay rejection across two synthetic ledgers.",
        "No connection to another blockchain or verified external finality.")
    checked("Talva USD","Devnet",usd["supply"]=="99000000" and usd["status"]=="observed",
        "TTUSD mint, transfer and burn reconciled to 99,000,000 test base units.",
        "No reserves, redeemability or authorized issuer.")
    checked("Talva Launch","Devnet",finance["tokenSupply"]=="1000000000000" and files["contracts/tests/asset-templates.test.mjs"],
        "Deployed a fixed supply test token. Asset templates passed their local checks.",
        "No public launchpad or listing service.")
    checked("Talva Grid","Devnet",files["services/indexer/indexer.test.mjs"] and files["services/network-observer/observer.test.mjs"]
        and bench["concurrent"]["matchingReceipts"]==128,
        "Local RPC observations compared across four nodes. Indexer and observer checks passed.",
        "No external uptime or API service guarantee.")
    checked("Talva DAO","Devnet + clock",auto["verifiedNodes"]==4 and auto["dao"]["yes"]==5 and
        auto["dao"]["reservedTLV"]=="2" and auto["dao"]["disbursedTLV"]=="0" and clock["dao"]["earlyAndRepeatRefused"],
        "Five of nine voters reserved 2 test TLV. Early execution was rejected.",
        "Treasury governance only. Post-delay execution used a simulated clock.")
    checked("Talva ID","Devnet",ids["lease"],"Committed, revealed and resolved a leased alias.",
        "Contract demonstration. No global wallet resolution.")
    checked("Talva Vault","Devnet",vault["lockedAfterCancel"]=="0" and vault["cancellation"],
        "Early claim reverted. Cancellation returned the locked principal.",
        "Temporary escrow, with no audited custody service.")
    checked("Talva Proof","Devnet",proof==read("proof-offline") and proof["txId"]==network["txId"]
        and proof["included"] is True and proof["executionVerified"] is False and proof["stateVerified"] is False
        and proof["height"]==network["height"]==len(inclusion["headers"]) and 0<=proof["index"]<len(inclusion["transactionHashes"])
        and base64.b64decode(inclusion["transactionHashes"][proof["index"]],validate=True).hex()==network["txId"]
        and 0<proof["signedPower"]<=proof["totalPower"]
        and proof["signedPower"]*3>proof["totalPower"]*2,
        "Verified block inclusion online and offline with "+str(proof["signedPower"])+"/"+str(proof["totalPower"])+" signed power.",
        "Static validator set through height 256. No execution or application state proof.")
    checked("Talva Flow","Devnet",ids["stream"],"Funded a stream and reconciled payout at maturity.",
        "Single stream on the disposable network.")
    checked("Talva Intent","Devnet",auto["receipts"]==35 and auto["reverts"]==4 and auto["intent"]["paidTLV"]=="2"
        and auto["intent"]["returnedTLV"]=="1" and clock["intent"]["replayRefused"],
        "Two scheduled payments settled. Revocation refunded one test TLV.",
        "Fixed executor and payee. No arbitrary wallet automation.")
    checked("Talva Labs","Measurement",all(bench[key]["verifiedTransfers"]==32 and bench[key]["matchingReceipts"]==128
           for key in ("sequential","concurrent")),
        "64 transfers. Four-node p95 receipt time "+str(bench["sequential"]["allFourMs"]["p95"])+" ms sequential and "+
        str(bench["concurrent"]["allFourMs"]["p95"])+" ms with four concurrent transfers.",
        "32 samples per mode on one computer. Includes polling and SDK work.")
    checked("Talva Grants","Devnet",ids["grant"],"Voted, settled a grant and blocked repeat settlement.",
        "One development proposal. No public grant fund.")
    if len(rows)!=20 or len({r["product"] for r in rows})!=20:
        raise ValueError("Required product coverage missing")
    return checks,rows


def publish(out,pin):
    checks,rows=collect(out,pin)
    now=datetime.now(timezone.utc).isoformat(timespec="seconds")
    gates=json.loads((ROOT/'docs/launch-gates.json').read_text(encoding="utf8"))
    blocked=[g["id"] for g in gates if g["status"]!="approved"]
    digest={f.name:hashlib.sha256(f.read_bytes()).hexdigest() for f in out.glob("*.json") if f.name!="report.json"}
    report=dict(created=now,network="talva-devnet-1",genesis=pin,nodeTests=checks["node_tests"],
                local=rows,productionReady=False,unapproved=blocked,sha256=digest)
    (out/"report.json").write_text(json.dumps(report,indent=2)+"\n",encoding="utf8")
    card=''.join('<article><header><b>'+escape(r["product"])+'</b><span>'+escape(r["mode"])+'</span></header><p>'+
        escape(r["detail"])+'</p><small>'+escape(r["limits"])+'</small></article>' for r in rows)
    mark=base64.b64encode((ROOT/"packages/brand/talva-lockup-inverse.svg").read_bytes()).decode()
    template=(ROOT/'scripts/labs.html').read_text(encoding='utf8')
    for key,value in {"COUNT":str(len(rows)),"MARK":mark,"CARDS":card,"DATE":now,"PIN":pin,"TESTS":str(report["nodeTests"]),
                      "BLOCKED":str(len(blocked)),"GATES":" · ".join(map(escape,blocked))}.items():
        template=template.replace("@"+key+"@",value)
    (out/"report.html").write_text(template,encoding="utf8")
