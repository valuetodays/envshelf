# Domain model

Phase 02 implements User, Session, SystemMetadata and minimal ActivityEvent records. Other entities remain proposals. All enabled users have equal business access. Shared user management excludes the actor and ID 1. An authenticated account can rename itself and change its password with its current password. ID 1 alone has the offline operator recovery path.

| Entity | Identity and attributes |
| --- | --- |
| User | immutable ID, username, password hash, enabled, timestamps |
| Session | opaque random credential digest, user ID, expiry, timestamps |
| Folder | immutable ID, name, timestamps |
| Collection | immutable ID, folder ID, name, revision, timestamps |
| Variable | immutable ID, collection ID, key, encrypted value envelope, remark, timestamps |
| AccessToken | immutable ID, name, credential digest, creator snapshot, optional expiry, last used, timestamps |
| TokenGrant | token ID + collection ID |
| ActivityEvent | immutable ID, UTC time, actor kind/ID/name snapshot, action, target identity, outcome, safe metadata |
| SystemMetadata | schema state, durable account-initialized marker and authenticated master-key check |

Relationships: Folder 1:N Collection; Collection 1:N Variable; AccessToken N:M Collection via TokenGrant; User 1:N Session. Actor snapshots survive account deletion and are not authorization dependencies.

Invariants: no nested folders, unique names and keys in scope, IDs are never reused (especially collection IDs and ID 1). Startup may create user ID 1 exactly once, with the account-initialized marker in the same transaction; subsequent startup must not replace it. Only authenticated users can mutate business resources. Token grants authorize export only; zero grants authorize nothing. Deleting a collection removes its variables and grants; copied collection gets new ID and no inherited grants.

Proposed concurrency control: collection revision changes on variable mutations; import preview carries revision and apply rejects stale previews. Define case sensitivity and exact key/name constraints before core implementation.
