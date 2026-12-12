# Account feature withdrawn

Registration, login, logout, session lookup, reset and account-deletion endpoints are removed together with `/account`, preview forms, navigation links, authentication implementation and setup templates. The downloader continues to work without a MediaGrab account. Social-platform profile metadata is unrelated and is retained.

No production database or backup has been accessed or erased. If the feature was deployed, the administrator must separately remove the account database (`AUTH_DB_PATH`, or `DATA_DIR/accounts.sqlite3`), associated WAL/SHM files and any backups according to their retention policy. Review environment configuration and remove obsolete AUTH_* / SMTP_* settings if they are not used by another service. Previously issued auth cookies are no longer consumed by any route in this application; database files remain ignored by Git.

The offline shell cache revision changes so returning clients obtain the account-free navigation. This does not claim to remotely erase browser cookies or deployment backups.
