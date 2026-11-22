# Add a native candidate memoir

Use [unit setup](unit-setup.md#create-and-connect) for both the first memoir and
another memoir on the same server. Each has its own unit directory, ordinary
memory, private editor memory and owner credential. The private `unit-create`
command binds one request and operation key to recoverable creation and credential
delivery. It starts no service, installs no client configuration, supplies no
funds and selects no provider.

Prepare the exact private request described in that guide, then run:

```sh
node src/local-admin.ts unit-create /private/units/research research /private/create-research.json
```

Keep the selected directory, operation key and request after an interrupted or
uncertain result. Investigate, then retry the same inputs. Completed retries
preserve later work and credential changes; a new directory or key must not hide
an uncertain creation. The result names the private connection file without
printing its secret. Client installation, access verification and processing
remain deliberate separate steps in the setup guide.

The old `local-admin init` and `local-admin create` commands are retired in this
candidate. Existing installed v0.3 data needs the separately authorized
[conversion](v04-conversion.md), not another old-layout creation. Historical
creation receipts and exact delivery files remain interpretable for conversion
and removal custody; their presence does not authorize replaying creation or
changing current access. Source-level native creation is not installed-transition
or complete lifecycle acceptance.
