import {once} from 'node:events'
import {createSite} from './server.mjs'
import {localOrigin,sites} from './sites.mjs'

const basePort = Number(process.env.TALVA_SITES_PORT ?? sites.network.port)
const selected = process.argv.length > 2 ? [...new Set(process.argv.slice(2))] : Object.keys(sites)
const servers = []
try {
  for (const site of selected) {
    const url = new URL(localOrigin(site,basePort))
    const server = createSite(process.env, {site,basePort})
    servers.push(server)
    server.listen(Number(url.port),url.hostname)
    await once(server,'listening')
  }
  for (const key of selected) console.log(sites[key].domain.padEnd(24),localOrigin(key,basePort)+'/')
} catch (e) {
  for (const server of servers) server.close()
  console.error(e.code === 'EADDRINUSE' ? 'Port busy. Choose a free range with TALVA_SITES_PORT.' : e.message)
  process.exitCode = 1
}
