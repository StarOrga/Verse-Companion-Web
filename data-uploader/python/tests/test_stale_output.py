"""A re-extract into the same `<channel>-<patch>` folder starts from zero."""
from sc_extract.extract import _clean_stale_output


def test_every_uploaded_dir_and_the_old_manifest_are_removed(tmp_path):
    for sub in ("ships", "missions", "locations", "previews"):
        (tmp_path / sub).mkdir()
        (tmp_path / sub / "old.json").write_text("{}", encoding="utf-8")
    (tmp_path / "manifest.json").write_text("{}", encoding="utf-8")

    _clean_stale_output(tmp_path, include_records=False)

    # A contract the new build removed must not be uploaded for it.
    assert not (tmp_path / "missions").exists()
    assert not (tmp_path / "locations").exists()
    assert not (tmp_path / "ships").exists()
    # An aborted run must not look complete through the previous manifest.
    assert not (tmp_path / "manifest.json").exists()
    assert (tmp_path / "previews" / "old.json").exists()  # content-keyed cache stays


def test_a_fresh_folder_is_fine(tmp_path):
    _clean_stale_output(tmp_path, include_records=True)
