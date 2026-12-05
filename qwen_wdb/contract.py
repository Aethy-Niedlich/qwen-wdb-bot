"""qwen_wdb/contract.py — load + hash-pin the observation/action contract.

The contract hash is sha256 over the verbatim bytes of obs_layout.json + action_table.json.
Every checkpoint and policy export embeds this hash; loaders refuse a mismatch.
This is the anti-drift mechanism (DECISIONS.md P4/P8/P9 lessons).
"""
from __future__ import annotations
import hashlib
import json
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
CONTRACT_DIR = ROOT / "contracts"


def _sha256_bytes(b: bytes) -> str:
    return hashlib.sha256(b).hexdigest()


def contract_files() -> dict:
    return {
        "obs_layout": CONTRACT_DIR / "obs_layout.json",
        "action_table": CONTRACT_DIR / "action_table.json",
    }


def contract_hash() -> str:
    h = hashlib.sha256()
    for name in ("obs_layout", "action_table"):
        h.update(contract_files()[name].read_bytes())
    return h.hexdigest()


def load_contract() -> dict:
    obs = json.loads(contract_files()["obs_layout"].read_text())
    act = json.loads(contract_files()["action_table"].read_text())
    return {
        "obs_size": obs["obsSize"],
        "action_table": act["actionTable"],
        "n_actions": act["nActions"],
        "obs_version": obs["version"],
        "action_version": act["version"],
        "hash": contract_hash(),
    }


def assert_hash(expected: str) -> None:
    actual = contract_hash()
    if expected is not None and expected != actual:
        raise ValueError(
            f"Contract hash mismatch: checkpoint/export={expected} current={actual}. "
            "Refusing to load across a contract change. Re-train or pin the old contract."
        )


if __name__ == "__main__":
    c = load_contract()
    print(json.dumps(c, indent=2))
