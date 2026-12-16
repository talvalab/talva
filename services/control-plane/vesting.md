# Proposed vesting preview

The owner console can display the checked-in [TLV policy proposal](../../economics/policy/tlv.json) by completed UTC month. It has no launch date, live recipient, beneficiary mapping, claim, payout or custody function. No network, account, wallet key or operator-supplied file participates. The calendar in the development economics fixture is a test example.

The founder and company roles each have a proposed allocation of 1,000 basis points of the initial 1 billion TLV. Each grant is non-revocable in this proposal. The illustration uses month 0 through month 48. Months 0 through 11 have zero vested units. At month 12 the cumulative fraction is 12/48, or 25 million TLV per grant. Month 48 reaches the full 100 million TLV per grant.

The [Python reference](../../economics/accounting.py) counts complete UTC month anniversaries clamped from the original calendar day. The preview takes the completed month count directly. It floors the cumulative fraction in atlv before subtracting adjacent totals to obtain each increment. This keeps the final total exact.

The reader accepts only the fixed checked-in file. It compares LF-normalized bytes against the initializer's pinned SHA-256 and canonical JSON against the public economics digest. A change to either digest withholds the preview pending review. These checks identify a policy version. They do not establish operator or governance approval.

Run `node --test services/control-plane/vesting.test.mjs` from the repository root. The tests cover both file line endings, policy alterations, boundaries, rounding, cumulative conservation and agreement with the development economics evidence.
