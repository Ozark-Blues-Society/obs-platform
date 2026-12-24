# 0037 — ClubExpress import: join dates and member-type levels

Status: Accepted (Parker, 2026-12-24, Discord: "yes to all"; answer to Q-20261223-235005-29025, relayed from his laptop session).

## Decision

- **Join dates come from the exports (option A), with no code change.** ClubExpress can't make custom reports, so Parker builds the import file on his laptop from the Members Contact export and the Join Date report. His copy of the mapping names the join-date column as `joinedOn`. The member files and the script that builds them stay on his laptop. They never go on the factory server or in the repository.
- **Levels:** every ClubExpress member type maps to `individual` in Parker's mapping.
  - Musician Member → individual for now. The Society will offer an upgrade later.
  - Family → individual for each person. People who share an email address merge, as the importer already does.
- **Pending and Dropped members are left out** of the import file. Parker does this on his laptop, and the importer is unchanged.

## Consequences

- Imported members see the right "Member since" year.
- No imported member starts on the Band, Business or Sponsor level.
- `docs/clubexpress-import.md` records these choices next to the mapping instructions.
