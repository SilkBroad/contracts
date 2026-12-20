// SPDX-License-Identifier: Apache-2.0
pragma solidity 0.8.28;

interface IERC3009 {
    function transferWithAuthorization(address from, address to, uint256 value, uint256 validAfter,
        uint256 validBefore, bytes32 nonce, uint8 v, bytes32 r, bytes32 s) external;
    function transfer(address to, uint256 value) external returns (bool);
}

/// @title Pay-only-if-review-passes escrow (silkbroad#48). Testnet only until audited.
/// @notice A buyer pays into this contract with one EIP-3009 authorization whose nonce commits to the terms
/// (token, buyer, seller, reviewer, value, deadline, job). A reviewer's signed verdict releases the payment to the seller (pass) or
/// refunds the buyer (fail). After the deadline without a verdict, anyone can refund the buyer.
/// No owner, no fees, no upgrades. Anyone may submit an authorization or a verdict, so no party needs gas.
contract ReviewEscrow {
    struct Escrow {
        address token;
        address buyer;
        address seller;
        address reviewer;
        uint256 value;
        uint64 deadline;
    }

    bytes32 public immutable DOMAIN_SEPARATOR;
    bytes32 public constant VERDICT_TYPEHASH = keccak256("Verdict(bytes32 escrowId,bool pass)");
    mapping(bytes32 => Escrow) public escrows;

    event Opened(bytes32 indexed escrowId, address indexed buyer, address indexed seller, address reviewer, bytes32 jobId);
    event Released(bytes32 indexed escrowId);
    event Refunded(bytes32 indexed escrowId, bool timedOut);

    constructor() {
        DOMAIN_SEPARATOR = keccak256(abi.encode(
            keccak256("EIP712Domain(string name,string version,uint256 chainId,address verifyingContract)"),
            keccak256("SilkBroad ReviewEscrow"), keccak256("1"), block.chainid, address(this)));
    }

    /// @notice Terms of one escrow. The escrow id is escrowIdOf(terms).
    struct Terms {
        address token;
        address buyer;
        address seller;
        address reviewer;
        uint256 value;
        uint64 deadline;
        bytes32 jobId;
    }

    /// @notice The buyer's EIP-3009 authorization of `value` to this contract, signed with nonce = escrow id.
    struct Authorization {
        uint256 validAfter;
        uint256 validBefore;
        uint8 v;
        bytes32 r;
        bytes32 s;
    }

    /// @notice The escrow id, which is also the EIP-3009 nonce the buyer signs. It commits to every term, so a relayer
    /// cannot change them, and nobody can take a buyer's id with other terms.
    function escrowIdOf(Terms memory t) public pure returns (bytes32) {
        return keccak256(abi.encode(t));
    }

    /// @notice Pulls the buyer's payment in and opens the escrow. The escrow id is the authorization nonce.
    function open(Terms calldata t, Authorization calldata a) external returns (bytes32 escrowId) {
        require(t.seller != address(0) && t.reviewer != address(0) && t.value > 0, "terms");
        require(t.deadline > block.timestamp, "deadline");
        escrowId = escrowIdOf(t);
        // Ids are never reused: a settled escrow keeps its buyer, so the same terms cannot open twice.
        require(escrows[escrowId].buyer == address(0), "exists");
        escrows[escrowId] = Escrow(t.token, t.buyer, t.seller, t.reviewer, t.value, t.deadline);
        IERC3009(t.token).transferWithAuthorization(t.buyer, address(this), t.value, a.validAfter, a.validBefore,
            escrowId, a.v, a.r, a.s);
        emit Opened(escrowId, t.buyer, t.seller, t.reviewer, t.jobId);
    }

    /// @notice Settles with the reviewer's EIP-712 Verdict signature: pass pays the seller, fail refunds the buyer.
    /// A verdict counts until the escrow is settled, even after the deadline, as long as nobody refunded first.
    function settle(bytes32 escrowId, bool pass, uint8 v, bytes32 r, bytes32 s) external {
        Escrow memory e = take(escrowId);
        bytes32 digest = keccak256(abi.encodePacked("\x19\x01", DOMAIN_SEPARATOR,
            keccak256(abi.encode(VERDICT_TYPEHASH, escrowId, pass))));
        address signer = ecrecover(digest, v, r, s);
        require(signer != address(0) && signer == e.reviewer, "verdict");
        if (pass) {
            pay(e.token, e.seller, e.value);
            emit Released(escrowId);
        } else {
            pay(e.token, e.buyer, e.value);
            emit Refunded(escrowId, false);
        }
    }

    /// @notice After the deadline with no verdict, anyone can return the payment to the buyer.
    function refundExpired(bytes32 escrowId) external {
        require(block.timestamp >= escrows[escrowId].deadline, "early");
        Escrow memory e = take(escrowId);
        pay(e.token, e.buyer, e.value);
        emit Refunded(escrowId, true);
    }

    function take(bytes32 escrowId) private returns (Escrow memory e) {
        e = escrows[escrowId];
        require(e.value != 0, "none");
        escrows[escrowId].value = 0; // keep buyer set so the id cannot be reopened
    }

    function pay(address token, address to, uint256 value) private {
        (bool ok, bytes memory ret) = token.call(abi.encodeCall(IERC3009.transfer, (to, value)));
        require(ok && (ret.length == 0 || abi.decode(ret, (bool))), "transfer");
    }
}
