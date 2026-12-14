# CCS School Management — Firestore Security Specification (Phase 0 TDD)

## 1. Data Invariants
1. **Strict Role-Based Access Control (RBAC)**:
   - Bootstrapped Headteacher (`councilcollegiateschool2024@gmail.com` with verified email) or users with `users/{uid}.role == 'headteacher'` and `status == 'approved'` hold full administrative control.
   - **Fee Collection Exclusivity**: ONLY `headteacher` can create, update, or delete documents in `/fees/{feeId}`. `admin` has strictly read-only access to `/fees/{feeId}`.
   - **Self-Registration Escalation Block**: Users creating their own `/users/{userId}` document cannot assign themselves `headteacher` or `admin` unless they match the bootstrapped verified Headteacher email; all other self-registrations must start as `student` / `pending` or be created by `headteacher`/`admin`.
   - **PII Protection**: `/users/{userId}` reads are restricted to the document owner (`request.auth.uid == userId`) or `headteacher`/`admin`.
2. **Duplicate Mobile Number Lock**:
   - `/phoneRegistry/{phoneId}` enforces `create` only when `!exists(...)`, preventing duplicate normalized phone registrations across accounts.
3. **Immutable Audit & Ownership Fields**:
   - `createdAt`, `uid`, `ownerId`, `collectedBy`, `authorId`, and `schoolId` cannot be mutated after creation.
4. **Strict Payload Boundaries & Anti-Update-Gap**:
   - Every write (`create` and `update`) calls its standalone `isValid[Entity]()` helper with exact `hasAll` + `hasOnly` key checks, `.size()` limits on every string/array, and `request.time` timestamp validation.
5. **No Blanket List Queries & Zero `get()` Inside `allow list`**:
   - Every `allow list` validates `resource.data` directly without `get()` or `exists()` lookups.
6. **Atomic Per-Subject Marks Isolation (`/marks/{markId}`)**:
   - Deterministic IDs (`marks_{year}_{examId}_{className}_{studentId}_{subjectId}`) ensure saving one subject never overwrites another subject; only verified teachers/leadership (`isTeacherOrAbove()`) may create, update, or delete marks, and `createdAt`, `studentId`, `className`, `session`, `examKey`, `subjectKey`, and `schoolId` remain immutable after creation.

## 2. The "Dirty Dozen" Adversarial Payloads (All Must Return PERMISSION_DENIED)
1. **Privilege Escalation on Create**: Non-bootstrapped user creates `/users/{uid}` with `role: 'headteacher', status: 'approved'`.
2. **Role Self-Upgrade on Update**: Teacher updates own `/users/{uid}` changing `role` to `'headteacher'`.
3. **Admin Fee Collection Violation**: User with `role: 'admin'` attempts to create a `/fees/{feeId}` receipt (strictly Headteacher-only).
4. **Shadow Ghost Field Injection**: Creating a `/notices/{id}` or `/marks/{id}` containing an unlisted field `isVerified: true`.
5. **Unverified Email Spoofing**: Request claiming `email == 'councilcollegiateschool2024@gmail.com'` with `email_verified: false`.
6. **ID Poisoning Attack**: Writing a document with a 200-character or special-character document ID (`../../evil`).
7. **Oversized String Denial-of-Wallet**: Creating a `/students/{id}` with a 500-character `fullName`.
8. **Cross-User PII Read**: Regular student attempting `get` on another user's `/users/{otherUid}`.
9. **Immutable Timestamp Tampering**: Updating `/students/{id}` or `/marks/{id}` while altering `createdAt`.
10. **Fake Server Timestamp**: Creating `/notices/{id}` or `/marks/{id}` with a client-fabricated past `createdAt` instead of `request.time`.
11. **Terminal State Mutation**: Student/Teacher modifying an already `'approved'` `/leaves/{leaveId}` back to `'pending'` or changing `days`.
12. **Student Mark Tampering / Unauthenticated Read**: Student attempting to create/update/delete `/marks/{markId}`, or unauthenticated client attempting to read `/students/{id}`, `/marks/{id}`, or `/fees/{id}`.
