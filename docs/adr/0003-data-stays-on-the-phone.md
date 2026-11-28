# Data stays on the phone, with no sync or server at first

The first user is one person on one phone, so TWOmuch keeps its data in the browser's storage and backs it up by manual file export. This avoids depending on a login or a reachable home server, at the cost of no sync and of losing anything not exported if browser data is cleared.

## Consequences

Later backups to the home Raspberry Pi and ring capture need a server inbox that the app collects from, so storage is kept replaceable.

## Rejected

Hosting the primary data on the home Raspberry Pi from the start: it needs HTTPS and remote access before the app is usable.
