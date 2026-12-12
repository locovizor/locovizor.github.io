"""Compatibility entry point for the original build command."""
from pathlib import Path
from subprocess import run

run(['cargo', 'run', '--locked', '--bin', 'site'], cwd=Path(__file__).resolve().parent, check=True)
