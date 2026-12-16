// These illustrative cases are rendered at build time. No live account or node is queried.
const examples = {
  Network: {
    action: 'Trace a transfer',
    heading: 'Follow 12 test TLV',
    intro: 'See what happens between checking a payment and reading its receipt. Pick a stage to see what the sender knows.',
    cases: [
      ['Review', 'Wallet review', '12 test TLV', 'The sender checks the destination and amount on the local device before signing.',
        [['Recipient', 'Workshop'], ['Network', 'Private devnet'], ['Payment', 'Unsigned']]],
      ['Validate', 'Block proposal', 'In progress', 'Validators check a proposed block and vote on it. The sender still needs to check the outcome of this transfer.',
        [['Recipient', 'Workshop'], ['Amount', '12 test TLV'], ['Payment', 'Awaiting execution']]],
      ['Confirm', 'Transfer receipt', '12 test TLV', 'The receipt shows successful execution. Check the network and recipient before matching it to the original request.',
        [['Recipient', 'Workshop'], ['Block height', '128'], ['Execution', 'Successful']]]
    ]
  },
  Scan: {
    action: 'Inspect receipts',
    heading: 'Read the result',
    intro: 'Compare three outcomes for a 12 TLV test payment. A block number alone cannot tell you whether the recipient was paid.',
    cases: [
      ['Successful', 'Sample receipt A', '12 test TLV', 'The instruction ran successfully. Check the recipient and amount against the payment request.',
        [['Block height', '128'], ['Execution', 'Successful'], ['Received', '12 test TLV']]],
      ['Reverted', 'Sample receipt B', '0 test TLV', 'The transaction reached a block but the contract reverted. The payment did not reach its recipient.',
        [['Block height', '129'], ['Execution', 'Reverted'], ['Received', '0 test TLV']]],
      ['Pending', 'Sample request C', 'Unconfirmed', 'There is no receipt yet. Wait for the result before handing over goods or retrying the payment.',
        [['Block height', 'Unknown'], ['Execution', 'Pending'], ['Received', 'Unknown']]]
    ]
  },
  Wallet: {
    action: 'Review a request',
    heading: 'Spot the change',
    intro: 'The invoice asks for 12 test TLV for Workshop. Compare the request with two altered versions. These labels stand in for test addresses.',
    cases: [
      ['Original', 'Payment review', 'Details match', 'The recipient and amount match the invoice. A real review also checks the full address, fee, network and origin.',
        [['Recipient', 'Workshop'], ['Amount', '12 test TLV'], ['Network', 'Private devnet']]],
      ['Recipient', 'Payment review', 'Wrong recipient', 'The amount matches, but this request would pay a different account. Reject it and verify the original address.',
        [['Recipient', 'Warehouse'], ['Amount', '12 test TLV'], ['Network', 'Private devnet']]],
      ['Amount', 'Payment review', 'Wrong amount', 'An extra zero increases the amount tenfold. Reject the request and compare it with the invoice.',
        [['Recipient', 'Workshop'], ['Amount', '120 test TLV'], ['Network', 'Private devnet']]]
    ]
  },
  Pay: {
    action: 'Try a split',
    heading: 'Split 100 test TLV',
    intro: 'Choose a recipient count. Each plan groups all shares into one contract call. The network fee is separate from the 100 TLV payout.',
    cases: [ [50,50], [50,30,20], [40,30,20,10] ].map(shares => [
      shares.length + ' people', 'Payout plan', shares.reduce((sum,n)=>sum+n,0) + ' test TLV',
      'Every recipient must be registered. The payments succeed or revert together. No funds move in this example.',
      shares.map((amount,index)=>['Recipient ' + (index+1), amount + ' TLV', amount])
    ])
  },
  Finance: {
    action: 'Test a limit',
    heading: 'Try a paper order',
    intro: 'Set a buy limit for 10 test TLV. The sample book offers 4 TLV at 1.02 TTUSD each and another 6 at 1.05. These prices are fictional.',
    cases: [101,102,105].map(limit => {
      const filled = limit < 102 ? 0 : limit < 105 ? 4 : 10
      const cost = Math.min(filled,4)*102 + Math.max(filled-4,0)*105
      return [(limit/100).toFixed(2), 'Limit in TTUSD', filled===0?'Open':filled===10?'Filled':'Partial fill',
        filled===0?'The limit sits below both offers. No units trade.':filled===10?'Both offers fit the limit. The first four units still trade at the lower price.':'Only the first offer fits the limit. Six units stay open in the paper market.',
        [['Filled', filled+' TLV'], ['Still open', (10-filled)+' TLV'], ['Cost before fees', (cost/100).toFixed(2)+' TTUSD']]]
    })
  },
  Developers: {
    action: 'View commands',
    heading: 'Start on localhost',
    intro: 'Preview the commands for a disposable local network. Read the setup guide before running anything in your own checkout.',
    cases: [
      ['Prepare', 'Repository root', 'Install dependencies', 'Use Linux or WSL2 with the project toolchain. Start in a clean checkout.',
        [['Working directory', 'Repository root'], ['Terminal', '01']], 'make bootstrap'],
      ['Start', 'Private devnet', 'Run validators', 'Keep this process open. Save the genesis fingerprint from initialization and keep every listener on loopback.',
        [['Environment', 'Local only'], ['Terminal', '01']], 'make devnet-up'],
      ['Inspect', 'Test transfer', 'Read a receipt', 'Use a second terminal in the same checkout. Run the transfer demo, then start the local site to inspect the result.',
        [['Environment', 'Local only'], ['Terminal', '02']], 'make demo\nmake site-dev']
    ]
  }
}

export function exampleFor(site,esc) {
  const {action,heading,intro,cases}=examples[site.label]
  const buttons=cases.map(([label],i)=>
    `<button type="button" aria-controls="case-${i}" aria-pressed="${i===0}">${esc(label)}</button>`
  ).join('')
  const panels=cases.map(([label,title,value,note,rows,command],i)=>
    `<section id="case-${i}" class="sample" aria-label="${esc(label)}">
      <div class="cap"><span class="index">${esc(title)}</span><img src="/${site.mark}.svg" alt="" width="35" height="35"></div>
      <h3>${esc(value)}</h3>
      <dl>${rows.map(([key,text,share])=>`<div><dt>${esc(key)}</dt><dd>${share?`<meter min="0" max="100" value="${share}" aria-label="Share in percent"></meter>`:''}${esc(text)}</dd></div>`).join('')}</dl>
      ${command?`<pre><code>${esc(command)}</code></pre>`:''}
      <p>${esc(note)}</p>
    </section>`
  ).join('')
  return {action,html:`<section class="section wrap example" id="example" aria-labelledby="example-title">
    <div class="example-copy">
      <p class="eyebrow">Interactive example</p>
      <h2 id="example-title">${esc(heading)}<span>.</span></h2>
      <p class="summary">${esc(intro)}</p>
      <div class="choices" role="group" aria-label="${esc(heading)}" hidden>${buttons}</div>
    </div>
    <div class="samples" aria-live="polite" aria-atomic="true">${panels}</div>
  </section>`}
}
