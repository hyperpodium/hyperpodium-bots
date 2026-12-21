from __future__ import annotations

from pathlib import Path

import pytest

from hyperpodium_bots.create import TEMPLATES, main, next_steps, scaffold


@pytest.mark.parametrize("template", TEMPLATES)
@pytest.mark.parametrize("lang", ["ts", "py"])
def test_scaffold_every_template(tmp_path: Path, template: str, lang: str) -> None:
    dest = scaffold("my-bot", template, lang, cwd=tmp_path)
    env = (dest / ".env.example").read_text()
    assert "HL_ACCOUNT_ADDRESS=" in env
    assert "HL_AGENT_PRIVATE_KEY=\n" in env  # a name, never a value
    assert (dest / ".gitignore").read_text().find(".env") >= 0
    entry = "src/main.ts" if lang == "ts" else "main.py"
    assert (dest / entry).is_file()
    assert "HP_LIVE" in "".join(p.read_text() for p in dest.rglob("*") if p.is_file() and p.suffix in {".ts", ".py"})
    if lang == "ts":
        assert '"name": "my-bot"' in (dest / "package.json").read_text()


def test_refuses_non_empty_folder(tmp_path: Path) -> None:
    (tmp_path / "x").mkdir()
    (tmp_path / "x" / "f").write_text("1")
    with pytest.raises(FileExistsError):
        scaffold("x", cwd=tmp_path)


@pytest.mark.parametrize("name", ["Bad Name", "../x", "", "-x"])
def test_refuses_bad_names(tmp_path: Path, name: str) -> None:
    with pytest.raises(ValueError, match="project name"):
        scaffold(name, cwd=tmp_path)


def test_cli_prints_next_steps(tmp_path: Path, monkeypatch: pytest.MonkeyPatch, capsys: pytest.CaptureFixture[str]) -> None:
    monkeypatch.chdir(tmp_path)
    assert main(["demo", "--template", "mean-reversion", "--lang", "py"]) == 0
    out = capsys.readouterr().out
    assert "Next steps" in out
    assert "TESTNET" in out
    assert (tmp_path / "demo" / "main.py").is_file()
    assert main(["demo"]) == 1  # now exists and is not empty


def test_floor_agent_installs_the_floor_helpers_from_the_registries(tmp_path: Path) -> None:
    ts = scaffold("f-ts", "floor-agent", "ts", cwd=tmp_path)
    assert '"@hyperpodium/bots": "0.1.1"' in (ts / "package.json").read_text()
    py = scaffold("f-py", "floor-agent", "py", cwd=tmp_path)
    assert "hyperpodium-bots[floor]==0.1.1" in (py / "requirements.txt").read_text().splitlines()
    for lang in ("ts", "py"):
        text = next_steps("x", "floor-agent", lang).lower()
        assert "not yet" not in text
        assert "clone" not in text
    assert "@hyperpodium/bots" in next_steps("x", "floor-agent", "ts")
    assert "hyperpodium-bots[floor]" in next_steps("x", "floor-agent", "py")
