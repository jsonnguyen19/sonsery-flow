#!/usr/bin/env python3
"""
Setup script for Sonsery AI Workflow on Windows.
Creates aliases and configures the environment.
"""

import os
import sys
import shutil
from pathlib import Path


def get_home() -> Path:
    """Get home directory."""
    return Path(os.environ.get("USERPROFILE", os.environ.get("HOME", "~")))


def create_config_dir() -> Path:
    """Create config directory."""
    config_dir = get_home() / ".config" / "sonsery"
    config_dir.mkdir(parents=True, exist_ok=True)
    return config_dir


def copy_scripts(project_root: Path, config_dir: Path) -> None:
    """Copy essential scripts to config directory."""
    scripts = [
        "watchctx.py",
        "ctx.py",
        "ctx.bat",
        "ctx.ps1",
        "ai-dev-agent.zsh",
        "ai-dev-help.zsh",
        "ai-dev-workflow.zsh",
        "watchctx.zsh",
    ]
    
    for script in scripts:
        src = project_root / script
        if src.exists():
            dst = config_dir / script
            shutil.copy2(src, dst)
            print(f"✓ Copied: {script}")


def create_profile_aliases() -> None:
    """Create PowerShell profile with aliases."""
    profile_env = os.environ.get("PROFILE", "")
    # Check if PROFILE is valid (not just "." or empty)
    if profile_env and profile_env != "." and Path(profile_env).exists():
        profile_path = Path(profile_env)
    else:
        profile_path = get_home() / "Documents" / "WindowsPowerShell" / "Microsoft.PowerShell_profile.ps1"
    
    print(f"  Profile path: {profile_path}")
    profile_path.parent.mkdir(parents=True, exist_ok=True)
    
    aliases = f"""
# Sonsery AI Workflow aliases
$SONSERY_HOME = "{get_home() / '.config' / 'sonsery'}"

# Fix for WSL path access
if ($env:WSL_DISTRO_NAME) {
    $SONSERY_HOME = $SONSERY_HOME -replace '\\\\', '/'
}

function watchctx {{ python $SONSERY_HOME\\watchctx.py }}
function stagedctx {{ python $SONSERY_HOME\\ctx.py stagedctx @args }}
function changesctx {{ python $SONSERY_HOME\\ctx.py changesctx @args }}
function treectx {{ python $SONSERY_HOME\\ctx.py treectx @args }}
function smartctx {{ python $SONSERY_HOME\\ctx.py smartctx @args }}
function cnctx {{ python $SONSERY_HOME\\ctx.py cnctx @args }}
function stagechanges {{ python $SONSERY_HOME\\ctx.py stagechanges @args }}
function undochanges {{ python $SONSERY_HOME\\ctx.py undochanges @args }}
function runctx {{ python $SONSERY_HOME\\ctx.py runctx @args }}
function helpctx {{ python $SONSERY_HOME\\ctx.py helpctx @args }}

# Export functions
Export-ModuleMember -Function *
"""
    
    # Check if aliases already exist
    if profile_path.exists():
        content = profile_path.read_text(encoding="utf-8")
        if "# Sonsery AI Workflow aliases" in content:
            print("⚠️  Aliases already exist in profile")
            return
    
    # Append aliases
    with profile_path.open("a", encoding="utf-8") as f:
        f.write(aliases)
    
    print(f"✓ Added aliases to PowerShell profile: {profile_path}")


def create_cmd_aliases() -> None:
    """Create CMD aliases file."""
    config_dir = get_home() / ".config" / "sonsery"
    aliases_path = config_dir / "aliases.cmd"
    
    content = f"""@echo off
REM Sonsery AI Workflow aliases
set SONSERY_HOME={config_dir}

REM Usage: call aliases.cmd to load aliases

:watchctx
python %SONSERSY_HOME%\\watchctx.py
:stagedctx
python %SONSERSY_HOME%\\ctx.py stagedctx %*
:changesctx
python %SONSERSY_HOME%\\ctx.py changesctx %*
:treectx
python %SONSERSY_HOME%\\ctx.py treectx %*
:smartctx
python %SONSERSY_HOME%\\ctx.py smartctx %*
:cnctx
python %SONSERSY_HOME%\\ctx.py cnctx %*
:stagechanges
python %SONSERSY_HOME%\\ctx.py stagechanges %*
:undochanges
python %SONSERSY_HOME%\\ctx.py undochanges %*
:runctx
python %SONSERSY_HOME%\\ctx.py runctx %*
:helpctx
python %SONSERSY_HOME%\\ctx.py helpctx %*
"""
    
    aliases_path.write_text(content, encoding="utf-8")
    print(f"✓ Created CMD aliases file: {aliases_path}")


def create_wsl_setup_script() -> None:
    """Create WSL setup script."""
    config_dir = get_home() / ".config" / "sonsery"
    script_path = config_dir / "setup_wsl.sh"
    
    content = f"""#!/bin/bash
# Setup Sonsery AI Workflow for WSL

echo "Setting up Sonsery AI Workflow for WSL..."

# Install dependencies
sudo apt update
sudo apt install -y python3 python3-pip git tree ripgrep xclip

# Add to .zshrc or .bashrc
SHELL_RC="$HOME/.zshrc"
if [ ! -f "$SHELL_RC" ]; then
    SHELL_RC="$HOME/.bashrc"
fi

echo "" >> "$SHELL_RC"
echo "# Sonsery AI Workflow" >> "$SHELL_RC"
echo "export SONSERY_CONFIG_DIR={config_dir}" >> "$SHELL_RC"
echo "export PATH=\$SONSERY_CONFIG_DIR:\$PATH" >> "$SHELL_RC"
echo "" >> "$SHELL_RC"
echo "# Alias cho các lệnh" >> "$SHELL_RC"
echo "alias watchctx='python3 \$SONSERY_CONFIG_DIR/watchctx.py'" >> "$SHELL_RC"
echo "alias stagedctx='python3 \$SONSERY_CONFIG_DIR/ctx.py stagedctx'" >> "$SHELL_RC"
echo "alias changesctx='python3 \$SONSERY_CONFIG_DIR/ctx.py changesctx'" >> "$SHELL_RC"
echo "alias treectx='python3 \$SONSERY_CONFIG_DIR/ctx.py treectx'" >> "$SHELL_RC"
echo "alias smartctx='python3 \$SONSERY_CONFIG_DIR/ctx.py smartctx'" >> "$SHELL_RC"
echo "alias cnctx='python3 \$SONSERY_CONFIG_DIR/ctx.py cnctx'" >> "$SHELL_RC"
echo "alias stagechanges='python3 \$SONSERY_CONFIG_DIR/ctx.py stagechanges'" >> "$SHELL_RC"
echo "alias undochanges='python3 \$SONSERY_CONFIG_DIR/ctx.py undochanges'" >> "$SHELL_RC"
echo "alias runctx='python3 \$SONSERY_CONFIG_DIR/ctx.py runctx'" >> "$SHELL_RC"
echo "alias helpctx='python3 \$SONSERY_CONFIG_DIR/ctx.py helpctx'" >> "$SHELL_RC"
echo "export PATH=\$SONSERY_CONFIG_DIR:\$PATH" >> "$SHELL_RC"
echo "" >> "$SHELL_RC"
echo "# Alias cho các lệnh" >> "$SHELL_RC"
echo "alias watchctx='python3 \$SONSERY_CONFIG_DIR/watchctx.py'" >> "$SHELL_RC"
echo "alias stagedctx='python3 \$SONSERY_CONFIG_DIR/ctx.py stagedctx'" >> "$SHELL_RC"
echo "alias changesctx='python3 \$SONSERY_CONFIG_DIR/ctx.py changesctx'" >> "$SHELL_RC"
echo "alias treectx='python3 \$SONSERY_CONFIG_DIR/ctx.py treectx'" >> "$SHELL_RC"
echo "alias smartctx='python3 \$SONSERY_CONFIG_DIR/ctx.py smartctx'" >> "$SHELL_RC"
echo "alias cnctx='python3 \$SONSERY_CONFIG_DIR/ctx.py cnctx'" >> "$SHELL_RC"
echo "alias stagechanges='python3 \$SONSERY_CONFIG_DIR/ctx.py stagechanges'" >> "$SHELL_RC"
echo "alias undochanges='python3 \$SONSERY_CONFIG_DIR/ctx.py undochanges'" >> "$SHELL_RC"
echo "alias runctx='python3 \$SONSERY_CONFIG_DIR/ctx.py runctx'" >> "$SHELL_RC"
echo "alias helpctx='python3 \$SONSERY_CONFIG_DIR/ctx.py helpctx'" >> "$SHELL_RC"

echo ""
echo "✓ Setup complete!"
echo "✓ Please run: source $SHELL_RC"
echo ""
echo "Try: helpctx"
"""
    
    script_path.write_text(content, encoding="utf-8")
    script_path.chmod(0o755)
    print(f"✓ Created WSL setup script: {script_path}")


def main() -> int:
    """Main entry point."""
    print("Sonsery AI Workflow - Windows Setup")
    print("=" * 50)
    
    project_root = Path(__file__).parent
    config_dir = create_config_dir()
    
    print(f"\nConfig directory: {config_dir}")
    
    # Copy scripts
    print("\n📁 Copying scripts...")
    copy_scripts(project_root, config_dir)
    
    # Create aliases
    print("\n⚙️  Creating aliases...")
    create_profile_aliases()
    create_cmd_aliases()
    create_wsl_setup_script()
    
    print("\n" + "=" * 50)
    print("✅ Setup complete!")
    print()
    print("Next steps:")
    print("1. PowerShell: Restart PowerShell or run: . $PROFILE")
    print("2. CMD: Run: aliases.cmd")
    print("3. WSL: Run: ~/.config/sonsery/setup_wsl.sh")
    print()
    print("Test:")
    print("  helpctx")
    print("  treectx . 2")
    print("  smartctx 'function'")
    print()
    print("🚀 Happy coding!")
    
    return 0


if __name__ == "__main__":
    sys.exit(main())
