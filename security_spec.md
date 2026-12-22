# Security Specification — Trading Journal Firestore Rules

## 1. Data Invariants
1. Every document under `/users/{userId}` and `/users/{userId}/accounts/{accountId}` belongs exclusively to the authenticated, email-verified user whose `request.auth.uid == userId`.
2. No unauthenticated or cross-user read, list, create, update, or delete is permitted anywhere in the database (default deny catch-all at top).
3. No shadow/extra fields are permitted on create (`hasAll` + `hasOnly`) or update (`diff().affectedKeys().hasOnly(...)`).
4. `ownerId`, `uid`, `id`, and `createdAt` are immutable after creation; `createdAt` and `updatedAt` must equal `request.time`.
5. `accountId` and `userId` path variables must satisfy `^[a-zA-Z0-9_\\-]+$` and length `<= 128`.
6. `trades` array on each account is strictly bounded (`1 <= size <= 200`) with map elements validated at index 0.
7. Numeric settings enforce non-negative bounds (`startingCapital`, `profitPct`, `lossPct`, `tpTargetPct >= 0`, `usdtInrRate > 0`).
8. Currency fields only accept `'INR'` or `'USDT'`.

## 2. The "Dirty Dozen" Attack Payloads (All Must Return PERMISSION_DENIED)
1. **Unauthenticated Read**: `GET /users/u1/accounts/acc1` with `auth: null`.
2. **Cross-User Read**: `GET /users/u1/accounts/acc1` with `auth.uid: "u2"`.
3. **Unverified Email Write**: `CREATE /users/u1` with `email_verified: false`.
4. **Identity Spoofing on Create**: `CREATE /users/u1/accounts/acc1` with `ownerId: "u2"`.
5. **Shadow Field Injection on Create**: `CREATE /users/u1/accounts/acc1` adding `isAdmin: true`.
6. **Shadow Field Injection on Update**: `UPDATE /users/u1/accounts/acc1` adding `verified: true`.
7. **ID Poisoning**: `CREATE /users/u1/accounts/bad$id/extra` or 200-char ID.
8. **Owner Mutation on Update**: `UPDATE /users/u1/accounts/acc1` changing `ownerId` from `"u1"` to `"u2"`.
9. **Timestamp Forgery**: `CREATE /users/u1/accounts/acc1` with client-supplied past `createdAt`.
10. **Invalid Currency Enum**: `UPDATE /users/u1/accounts/acc1` with `displayCurrency: "DOGE"`.
11. **Oversized Trades Array**: `UPDATE /users/u1/accounts/acc1` with `trades` length `201`.
12. **Negative Exchange Rate**: `UPDATE /users/u1/accounts/acc1` with `usdtInrRate: -5`.

## 3. Verification
Rules are linted with `@firebase/eslint-plugin-security-rules` and audited against every invariant above before deployment via `DeployRules`.
