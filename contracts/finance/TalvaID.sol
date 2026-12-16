// SPDX-License-Identifier: MIT
pragma solidity 0.8.35;

import "../consumer/DevnetAccounts.sol";

/// @notice A local alias lease for a registered account. Display clients must confirm the full account ID.
contract TalvaID is DevnetAccounts {
    struct Lease { address owner; uint256 expires; }
    struct Request { bytes32 digest; uint256 height; }
    mapping(bytes32 => Lease) private leases;
    mapping(address => Request) public requests;
    uint256 public constant TERM = 100_000;
    uint256 public constant WINDOW = 100;
    error BadLabel();
    error BadCommitment();
    error Occupied();
    event Committed(address indexed account, bytes32 digest);
    event Leased(bytes32 indexed key, address indexed account, string label, uint256 expires);

    constructor() {
        _onlyDevnet();
        _plainPQ(msg.sender);
    }

    function keyOf(string calldata label) public pure returns (bytes32) {
        bytes calldata name = bytes(label);
        if (name.length < 3 || name.length > 32) revert BadLabel();
        for (uint256 i; i < name.length; ++i) {
            uint8 ch = uint8(name[i]);
            if ((ch < 97 || ch > 122) && (i == 0 || ch < 48 || ch > 57)) revert BadLabel();
        }
        return keccak256(name);
    }

    /// @dev One outstanding request per account. Compute digest locally with a fresh secret salt.
    function commit(bytes32 digest) external {
        _plainPQ(msg.sender);
        if (digest == bytes32(0)) revert BadCommitment();
        requests[msg.sender] = Request(digest, block.number);
        emit Committed(msg.sender, digest);
    }

    function reveal(string calldata label, bytes32 salt) external {
        _plainPQ(msg.sender);
        bytes32 key = keyOf(label);
        Request memory r = requests[msg.sender];
        if (salt == bytes32(0) || block.number <= r.height || block.number > r.height + WINDOW ||
            r.digest != keccak256(abi.encode(block.chainid, address(this), msg.sender, key, salt))) {
            revert BadCommitment();
        }
        if (block.number < leases[key].expires) revert Occupied();
        delete requests[msg.sender];
        _assign(key, label);
    }

    function renew(string calldata label) external {
        bytes32 key = keyOf(label);
        Lease memory record = leases[key];
        if (record.owner != msg.sender || block.number >= record.expires) revert Occupied();
        _plainPQ(msg.sender);
        _assign(key, label);
    }

    function resolve(string calldata label) external view returns (address account, uint256 expires) {
        Lease memory record = leases[keyOf(label)];
        if (block.number >= record.expires) return (address(0), 0);
        _plainPQ(record.owner);
        return (record.owner, record.expires);
    }

    function _assign(bytes32 key, string calldata label) private {
        uint256 end = block.number + TERM;
        leases[key] = Lease(msg.sender, end);
        emit Leased(key, msg.sender, label, end);
    }
}
