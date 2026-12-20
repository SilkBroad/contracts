// SPDX-License-Identifier: Apache-2.0
pragma solidity ^0.8.20;

import {x402BatchSettlement} from "../src/x402BatchSettlement.sol";
import {X402BatchSettlementTest} from "./x402BatchSettlement.t.sol";

/// @dev Only a local fixture. Neither the receipt nor the authorizer is a production bridge.
contract SilkBroadSettlementReplay is X402BatchSettlementTest {
    uint128 private constant ESCROW = 10_000;

    function receiptPrice() private view returns (uint128) {
        string memory scenario = vm.readFile("./test/silkbroad-receipt-fixture.json");
        assertNotEq(vm.parseJsonBytes32(scenario, ".receiptId"), bytes32(0));
        uint256 price = vm.parseJsonUint(scenario, ".mockedPriceAtoms");
        assertEq(price, 3_000);
        return uint128(price);
    }

    function test_silkbroad_sellerAndBuyerRecoverIndependently() public {
        uint128 price = receiptPrice();
        x402BatchSettlement.ChannelConfig memory config = _makeConfig();
        bytes32 id = _channelId(config);
        uint256 buyerBefore = token.balanceOf(payerWallet.addr);
        uint256 sellerBefore = token.balanceOf(receiverWallet.addr);

        vm.prank(payerWallet.addr);
        _deposit(config, ESCROW);
        vm.prank(payerWallet.addr);
        settlement.initiateWithdraw(config, ESCROW);

        x402BatchSettlement.VoucherClaim[] memory claims = new x402BatchSettlement.VoucherClaim[](1);
        claims[0] = _makeVoucherClaim(config, price, price);
        // The actual receiver claims directly, not its delegate or a facilitator.
        vm.startPrank(receiverWallet.addr);
        settlement.claim(claims);
        settlement.claim(claims); // Same cumulative voucher must not double-pay.
        settlement.settle(receiverWallet.addr, address(token));
        settlement.settle(receiverWallet.addr, address(token));
        vm.stopPrank();

        vm.warp(block.timestamp + WITHDRAW_DELAY);
        vm.prank(payerWallet.addr);
        settlement.finalizeWithdraw(config);

        assertEq(_getChannel(id).totalClaimed, price);
        assertEq(_getPendingWithdrawal(id).initiatedAt, 0);
        assertEq(token.balanceOf(receiverWallet.addr) - sellerBefore, price);
        assertEq(buyerBefore - token.balanceOf(payerWallet.addr), price);
        assertEq(token.balanceOf(address(settlement)), 0);
    }

    function test_silkbroad_unclaimedVoucherCanLoseBacking() public {
        uint128 price = receiptPrice();
        x402BatchSettlement.ChannelConfig memory config = _makeConfig();
        uint256 buyerBefore = token.balanceOf(payerWallet.addr);
        vm.startPrank(payerWallet.addr);
        _deposit(config, ESCROW);
        settlement.initiateWithdraw(config, ESCROW);
        vm.stopPrank();

        x402BatchSettlement.VoucherClaim[] memory claims = new x402BatchSettlement.VoucherClaim[](1);
        claims[0] = _makeVoucherClaim(config, price, price);
        // Even a valid signed nonzero voucher reserves nothing until it is claimed.
        vm.warp(block.timestamp + WITHDRAW_DELAY);
        vm.prank(payerWallet.addr);
        settlement.finalizeWithdraw(config);
        assertEq(token.balanceOf(payerWallet.addr), buyerBefore);

        vm.prank(receiverWallet.addr);
        vm.expectRevert(x402BatchSettlement.ClaimExceedsBalance.selector);
        settlement.claim(claims);
    }
}
