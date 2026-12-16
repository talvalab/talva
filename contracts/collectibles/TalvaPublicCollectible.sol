// SPDX-License-Identifier: MIT
pragma solidity 0.8.35;

import {ERC721} from "@openzeppelin/contracts/token/ERC721/ERC721.sol";

/// @notice A capped, public, non-upgradeable ERC-721 collection for TALVA devnet.
/// @dev The metadata directory hash and issuer are fixed at construction.
///      TALVA restricts transfers and approvals to registered PQ accounts or deployed contracts.
contract TalvaPublicCollectible is ERC721 {
    uint256 public constant DEVNET_CHAIN_ID = 771811;
    uint256 public constant MAX_COLLECTION_SIZE = 10_000;
    address public immutable issuer;
    uint256 public immutable maxSupply;
    uint256 public minted;
    string private _directoryCID;

    error InvalidConfiguration();
    error UnsupportedAccount(address account);
    error NotIssuer();
    error CollectionFull();

    constructor(string memory name_, string memory symbol_, uint32 maxSupply_, string memory directoryCID_)
        ERC721(name_, symbol_)
    {
        if (block.chainid != DEVNET_CHAIN_ID || maxSupply_ == 0 || maxSupply_ > MAX_COLLECTION_SIZE
            || !_validName(bytes(name_)) || !_validSymbol(bytes(symbol_))
            || !_validCID(bytes(directoryCID_))) revert InvalidConfiguration();
        if (!_registered(msg.sender)) revert UnsupportedAccount(msg.sender);
        issuer = msg.sender;
        maxSupply = maxSupply_;
        _directoryCID = directoryCID_;
    }

    function metadataDirectoryCID() external view returns (string memory) {
        return _directoryCID;
    }

    function _baseURI() internal view override returns (string memory) {
        return string.concat("ipfs://", _directoryCID, "/");
    }

    function mint(address recipient) external returns (uint256 tokenId) {
        if (msg.sender != issuer || !_registered(issuer)) revert NotIssuer();
        if (minted >= maxSupply) revert CollectionFull();
        tokenId = ++minted;
        _safeMint(recipient, tokenId);
    }

    function approve(address to, uint256 tokenId) public override {
        if (to != address(0) && !_recognized(to)) revert UnsupportedAccount(to);
        super.approve(to, tokenId);
    }

    function setApprovalForAll(address operator, bool approved) public override {
        if (approved && !_recognized(operator)) revert UnsupportedAccount(operator);
        super.setApprovalForAll(operator, approved);
    }

    function _update(address to, uint256 tokenId, address auth) internal override returns (address) {
        if (!_recognized(to)) revert UnsupportedAccount(to);
        return super._update(to, tokenId, auth);
    }

    function _registered(address account) private view returns (bool) {
        if (account == address(0)) return false;
        (bool ok, bytes memory out) = address(0x101).staticcall{gas: 30_000}(
            abi.encodeWithSignature("isPQAccount(address)", account)
        );
        return ok && out.length == 32 && abi.decode(out, (uint256)) == 1;
    }

    function _recognized(address account) private view returns (bool) {
        return account.code.length != 0 || _registered(account);
    }

    function _validName(bytes memory label) private pure returns (bool) {
        if (label.length == 0 || label.length > 64 || label[0] == 0x20 || label[label.length - 1] == 0x20) return false;
        for (uint256 i; i < label.length; ++i) if (uint8(label[i]) < 32 || uint8(label[i]) > 126) return false;
        return true;
    }

    function _validSymbol(bytes memory ticker) private pure returns (bool) {
        if (ticker.length < 2 || ticker.length > 10) return false;
        for (uint256 i; i < ticker.length; ++i) {
            uint8 c = uint8(ticker[i]);
            if (!(c >= 65 && c <= 90) && !(i > 0 && c >= 48 && c <= 57)) return false;
        }
        return true;
    }

    /// @dev Accept canonical lowercase base32 CIDv1, dag-pb codec and a 32-byte sha2-256 digest.
    ///      This validates syntax, not availability nor that the DAG is a directory.
    function _validCID(bytes memory cid) private pure returns (bool) {
        if (cid.length != 59 || cid[0] != 0x62 || cid[1] != 0x61 || cid[2] != 0x66 || cid[3] != 0x79
            || cid[4] != 0x62 || cid[5] != 0x65 || cid[6] != 0x69 || cid[7] < 0x61 || cid[7] > 0x68)
            return false;
        for (uint256 i = 8; i < 59; ++i) {
            uint8 c = uint8(cid[i]);
            if (!(c >= 97 && c <= 122) && !(c >= 50 && c <= 55)) return false;
        }
        bytes1 last = cid[58];
        return last == 0x61 || last == 0x65 || last == 0x69 || last == 0x6d
            || last == 0x71 || last == 0x75 || last == 0x79 || last == 0x34;
    }
}
