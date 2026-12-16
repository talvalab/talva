import {linkHeader} from '/sites.mjs'
linkHeader()
const element = id => document.getElementById(id)
const form = element('studio')
const asset = element('asset')
const visibility = element('visibility')
const profile = element('profile')
const privacy = element('privacy')
const result = element('result')
const error = element('error')
const prepare = element('prepare')
const request = element('request')
const value = id => element(id).value
const nonzeroHex = id => /^[0-9a-f]{64}$/.test(id) && !id.endsWith('0'.repeat(40))
const network = 'talva-devnet-1'
const chainId = 771811
const stableMetadata = Object.freeze({
  name:'Talva Test USD', symbol:'TTUSD', decimals:6, outstandingCapBaseUnits:'1000000000000000'
})
const authoring = Object.freeze({
  standard:'node contracts/asset-templates/cli.mjs plan TRUSTED_GENESIS asset-request.json',
  stable:'node contracts/issuer-toolkit/cli.mjs plan TRUSTED_GENESIS asset-request.json',
  collectible:'node contracts/collectibles/cli.mjs plan TRUSTED_GENESIS asset-request.json'
})
const media = matchMedia('(prefers-color-scheme: dark)')
const theme = () => { document.documentElement.dataset.theme = media.matches ? 'dark' : 'light' }
media.addEventListener('change', theme)
theme()
function clear() {
  result.hidden = true
  request.textContent = ''
  error.textContent = ''
}
function update() {
  clear()
  for (const section of ['standard', 'stable', 'collectible']) {
    const box = element(section)
    box.hidden = box.disabled = asset.value !== section
  }
  profile.textContent = ({
    standard:'Public balances and transfers. Fixed supply at creation; no ongoing minting or administrator.',
    stable:'TTUSD has capped issuance and two-of-three issuer approvals, with eligibility and emergency controls. It is not backed, redeemable or USDT.',
    collectible:'A capped, public ERC-721 collection for registered TALVA accounts and compatible contracts. Talva Pass is a separate app.'
  })[asset.value]
  const supported = visibility.value === 'public'
  privacy.textContent = supported ? '' :
    'Unavailable: this build has no shielded transfer verifier or compatible wallet. No public fallback will be exported.'
  prepare.disabled = !supported
}
asset.addEventListener('change', update)
visibility.addEventListener('change', update)
form.addEventListener('input', clear)
form.addEventListener('submit', event => {
  event.preventDefault()
  clear()
  if (visibility.value !== 'public') {
    error.textContent = 'Shielded deployment is not available.'
    return
  }
  if (!form.reportValidity()) return
  const genesis = value('genesis'), deployerId = value('deployer'), deployerNonce = value('nonce')
  if (!/^[0-9a-f]{64}$/.test(genesis) || /^0+$/.test(genesis) || !nonzeroHex(deployerId) ||
      !/^(0|[1-9][0-9]{0,19})$/.test(deployerNonce) || BigInt(deployerNonce) >= 2n**64n-1n) {
    error.textContent = 'Check the nonzero genesis fingerprint, deployer ID and nonce.'
    return
  }
  const common = {network,chainId,genesis,deployerId,deployerNonce}
  let payload
  if (asset.value === 'standard') {
    const recipientId = value('recipient'), name = value('token-name'), symbol = value('symbol')
    const decimals = Number(value('decimals')), supplyBaseUnits = value('supply')
    if (!nonzeroHex(recipientId) || (deployerId !== recipientId && deployerId.slice(-40) === recipientId.slice(-40)) || name.trim() !== name || !/^[\x20-\x7e]{1,64}$/.test(name) ||
        !/^[A-Z][A-Z0-9]{1,9}$/.test(symbol) || !Number.isInteger(decimals) || decimals < 0 || decimals > 18 ||
        !/^[1-9][0-9]{0,38}$/.test(supplyBaseUnits) || BigInt(supplyBaseUnits) >= 2n**128n) {
      error.textContent = 'Check the token name, uppercase symbol, decimals (0–18), exact supply and recipient ID.'
      return
    }
    payload = {...common,recipientId,metadata:{name,symbol,decimals,supplyBaseUnits}}
  } else if (asset.value === 'collectible') {
    const name = value('collection-name'), symbol = value('collection-symbol')
    const cap = value('collection-cap'), metadataDirectoryCID = value('collection-cid')
    if (name.trim() !== name || !/^[\x20-\x7e]{1,64}$/.test(name) ||
        !/^[A-Z][A-Z0-9]{1,9}$/.test(symbol) || !/^[1-9][0-9]{0,4}$/.test(cap) ||
        Number(cap) > 10000 || !/^bafybei[a-h][a-z2-7]{50}[aeimquy4]$/.test(metadataDirectoryCID)) {
      error.textContent = 'Check the name, uppercase symbol, cap (1–10,000) and directory CID.'
      return
    }
    payload = {...common,metadata:{name,symbol,maxSupply:Number(cap),metadataDirectoryCID}}
  } else if (asset.value === 'stable') {
    const governorIds = [1,2,3].map(i => value('governor-'+i))
    if (!governorIds.every(nonzeroHex) || new Set(governorIds.map(x => x.slice(-40))).size !== 3) {
      error.textContent = 'Use three distinct, nonzero governor account IDs.'
      return
    }
    payload = {...common,governorIds,metadata:stableMetadata}
  } else { return }
  element('command').textContent = authoring[asset.value]
  request.textContent = JSON.stringify(payload, null, 2)
  result.hidden = false
})
element('download').addEventListener('click', () => {
  if (result.hidden || visibility.value !== 'public' || !request.textContent) return
  const link = document.createElement('a')
  const url = URL.createObjectURL(new Blob([request.textContent+'\n'],{type:'application/json'}))
  link.href = url
  link.download = 'asset-request.json'
  link.click()
  setTimeout(() => URL.revokeObjectURL(url),1000)
})
update()
