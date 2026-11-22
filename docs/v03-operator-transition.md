# Move an independent v0.3 installation to v0.4

Give this guide to the coding agent on the operator's machine. The first stable
target is `v0.4.0`. Obtain its published tag and reviewed full commit before
working on the installation. Keep the old installation and a verified private
backup. The native importer builds a separate unit and gives its owner a fresh
credential. Each additional memoir needs its own selection and access review.

## Agree on the move

1. Together, identify the actual running reader, processor, MCP client, source
   commit, memoir, endpoint and supervisor. Record paths and service names in
   the operator's private notes. Check which clients use multiple memoirs or
   live on another machine. Keep unrelated connections working. Obtain the
   operator's agreement on the maintenance window, who will have access after
   the move, and where private data may be read. Keep secrets on the machine.
2. Record relevant pending submissions, active tasks, external holds, access
   restrictions and unsent material. Agree how to finish or account for these
   before capture. Old work queues and client contexts do not transfer. A hold
   or unresolved privacy boundary requires its own review. Preserve existing
   backups byte-for-byte and keep the source software needed to recover them.
3. Choose the history treatment and disposition of old editorial guidance with
   the operator. Both SQLite modes retain supported current ordinary and private
   editor memory and exact sources. `preserve` also validates revisions and
   retirements. `current-state-only` omits past revisions and retired-only
   knowledge. Point out any loss the operator would care about and record the
   choice in the private [reviewed mapping](v04-conversion.md#review-a-sqlite-input).
   Neither mode carries logins, grants, balances, old jobs or fixed teaching.
   Review useful guidance for inclusion in current rules or editor memory.

## Capture and import

1. Prepare the [chosen release](release-install.md) beside the old code. Keep its
   files fixed. Use a private directory outside source and synced storage,
   with real paths, mode 0700 and `umask 077`. Arrange a separate destination
   unit, client configuration and loopback test port. Keep existing service
   registrations until the replacement is verified.
2. Stop intake and all possible writers under the installation's actual
   supervisor, including automatic restarts. Verify cessation. Make and verify
   a complete backup using the **installed v0.3 release** and its operator
   procedure. Include external configuration and access material in the
   operator's protected recovery plan. Keep that backup separate from the
   disposable working copy used for conversion.
3. On a separately authorized working copy, use SQLite's consistent backup
   facility to produce a new private SQLite file. Include all committed WAL
   content. Use rollback journaling on the **new** file, close it and check it
   has no sidecars. Record its SHA-256 and capture time. Never pass a backup
   bundle, JSON export, active database or isolated copy of a live WAL main
   file to the importer. If the operator can only supply an account capture,
   review the [account profile](v04-conversion.md#import-an-account-current-state-capture)
   and its different omissions before proceeding.

   For a stopped working copy, the SQLite CLI can make the converter input.
   Replace both paths below with the reviewed absolute paths. The private
   parent must exist and `import-input` must be new. Allow space for two
   database copies. The first captures committed changes from the working
   database and its WAL. Switching that capture to rollback journaling can
   leave a shared-memory file beside it on macOS. SQLite makes the final
   snapshot from the closed, normalized capture. Leave any sidecars in place.

   ```bash
   set -eu
   umask 077
   WORKING_DB=/absolute/private/working-copy/instance.sqlite
   cd /absolute/private/operator-staging
   mkdir -m 700 import-input
   cd import-input
   sqlite3 -readonly "$WORKING_DB" '.backup capture.sqlite'
   test "$(sqlite3 capture.sqlite 'PRAGMA journal_mode=DELETE;')" = delete
   sqlite3 -readonly capture.sqlite '.backup snapshot.sqlite'
   test "$(sqlite3 -readonly snapshot.sqlite 'PRAGMA journal_mode;')" = delete
   test "$(sqlite3 -readonly snapshot.sqlite 'PRAGMA quick_check;')" = ok
   for suffix in -wal -shm -journal; do test ! -e "snapshot.sqlite$suffix"; done
   shasum -a 256 snapshot.sqlite
   ```

4. From the new release's package root run the [private import
   command](v04-conversion.md#install-separately-from-historical-authority)
   with the reviewed checksum, mapping, new destination and a stable operation
   ID. Save its complete output privately. Record the input hash, memoir,
   history mode, retained counts, omission counts and digest, teaching
   fingerprint and connection file path. Counts of omitted records can cover
   other memoirs in the source. On interruption reuse the same inputs. On
   refusal preserve the result and investigate, including foreign links or
   schema mismatches. Keep the selected treatment of history explicit.

## Prove the replacement before switching clients

1. Use the imported unit and its returned connection file. **Skip
   `unit-create`.** Follow the client configuration portion of [create and
   connect](unit-setup.md#create-and-connect). Use the [provider setup and
   paused first start](install.md#3-select-openai-credentials-and-set-processing-limits)
   for the selected Mac or Linux host. Preserve private credential files and
   client state at their chosen paths. The operator chooses the credential
   route and approves any funding or model use.
2. Verify each process's loaded release and the port. Sign in through the
   new MCP client, run startup and use its context to read the expected index,
   a known ordinary page and its cited source. Compare the exact source with
   the operator's reference. With owner access, check a known private editor
   page and source separately. Check access boundaries without copying any
   private content into release notes. Review the import's omissions with the
   operator. Resolve unexpected differences before opening intake.
3. Switch the intended host to the tested client and start a **fresh** context.
   Verify which memoir it reaches. Reauthorize additional accounts and
   connections individually as agreed. With authorized processing, send one
   recognizable sourced fact, wait for the scribe's result and use another
   fresh context to read the saved page and its source. Record which checks
   passed and any outstanding provider test. Keep the old installation stopped
   and preserved through the agreed retention period.

If switchover fails before new intake or writes, stop the new services, verify
cessation and use the operator's reviewed plan to return clients to the intact
old service. Once the new unit has accepted work, preserve both states, fence
writers and reconcile or repair forward under review. Restoring an older
snapshot would discard new work.

Subsequent compatible v0.4 patches use the [direct native update](install.md#update-a-native-v04-installation)
from the actually installed version. Check the target release notes, schema
and service configuration before skipping intermediate patches. Keep the
same unit, account and client state across that update.
