# The alpha tag is part of the ship

- **A ship ends with its `alpha/vX.Y.Z` tag on the remote. Never ask the owner to set it, to approve it or to
  type a phrase for it.** A cloud session cannot push tags; `.github/workflows/tag-on-version.yml` sets the
  missing tag on every push to `main`, and `promote-tag.yml` does the same for a promotion the owner ordered.
- **Tag missing after a ship:** look at the run of `tag-on-version.yml`, fix it, start it again
  (`workflow_dispatch` on `main`). Report the tag only once `git ls-remote --tags origin alpha/vX.Y.Z` lists it.
- **A one-time setup that removes a recurring owner step is done, not offered.** When a ship result carries a
  `setupOffer`, set it up in the same ship and name it in the report.

**Why:** on 2026-12-28 the cloud ship of 0.326.2 left its tag out. The result named the permanent fix
(`setupOffer`), the report did not pass it on and asked the owner for "Tag setzen" instead, a second time after
0.325.10. The ship order already covers the tag.
