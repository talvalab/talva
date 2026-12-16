# Third-party software

Dependency versions are recorded in the applicable lockfiles and manifests. Third-party components retain their original licenses; the private first-party license notice does not supersede them. Do not redistribute a release archive before collecting and checking the exact transitive license and attribution inventory.

- [CometBFT](https://github.com/cometbft/cometbft), [go-ethereum](https://github.com/ethereum/go-ethereum) and the Go crypto dependencies: see the chain's resolved Go module graph and its dependency matrix.
- [OpenSSL](https://www.openssl.org/source/license.html) and native compiler tools are not vendored as binaries in the source repository. The private Windows devnet ZIP packages the OpenSSL 3.5.10 libcrypto DLL and includes its upstream license under `notices/`.
- [Solidity](https://github.com/ethereum/solidity) and the JavaScript dependency tree: see contracts/package-lock.json. No npm cache or node_modules are in this repository.
- [OpenZeppelin Contracts](https://github.com/OpenZeppelin/openzeppelin-contracts/releases/tag/v5.4.0) (MIT) provides the locked ERC-721 base for the devnet collectible. This Shanghai-compatible pin is not an audit or a production dependency decision.
- [qrcode-generator](https://github.com/kazuhikoarase/qrcode-generator) is used for optional wallet QR rendering (MIT), with exact dependency resolution in apps/wallet-desktop/package-lock.json.
- [Node.js 24.24.0](https://nodejs.org/en/blog/release/v24.24.0/) is bundled only in the private Windows devnet ZIP; its executable and full upstream license come from the same digest-pinned release archive. Python and system fonts are external dependencies, not TALVA branding assets. No Apple font or trademark is included.
