agentctx() {
  local prompt_file="prompts/agentctx.prompt"
  local global_prompt="$HOME/.config/sonsery/prompts/agentctx.prompt"

  if [[ ! -f "$prompt_file" ]]; then
    if [[ -f "$global_prompt" ]]; then
      prompt_file="$global_prompt"
    else
      echo "ERROR: prompt file not found at $prompt_file or $global_prompt"
      return 1
    fi
  fi

  powershell.exe -NoProfile -Command "[Console]::InputEncoding=[Console]::OutputEncoding=[System.Text.UTF8Encoding]::new(); Set-Clipboard ([Console]::In.ReadToEnd())" < "$prompt_file"

  echo "OK: copied agent workflow prompt"
}

testctx() {
  local prompt_file="prompts/test-smart.prompt"
  local global_prompt="$HOME/.config/sonsery/prompts/test-smart.prompt"

  if [[ ! -f "$prompt_file" ]]; then
    if [[ -f "$global_prompt" ]]; then
      prompt_file="$global_prompt"
    else
      echo "ERROR: prompt file not found at $prompt_file or $global_prompt"
      return 1
    fi
  fi

  powershell.exe -NoProfile -Command "[Console]::InputEncoding=[Console]::OutputEncoding=[System.Text.UTF8Encoding]::new(); Set-Clipboard ([Console]::In.ReadToEnd())" < "$prompt_file"

  echo "OK: copied test smart workflow prompt"
}

reviewctx() {
  local prompt_file="prompts/reviewctx.prompt"
  local global_prompt="$HOME/.config/sonsery/prompts/reviewctx.prompt"

  if [[ ! -f "$prompt_file" ]]; then
    if [[ -f "$global_prompt" ]]; then
      prompt_file="$global_prompt"
    else
      echo "ERROR: prompt file not found at $prompt_file or $global_prompt"
      return 1
    fi
  fi

  powershell.exe -NoProfile -Command "[Console]::InputEncoding=[Console]::OutputEncoding=[System.Text.UTF8Encoding]::new(); Set-Clipboard ([Console]::In.ReadToEnd())" < "$prompt_file"

  echo "OK: copied code review workflow prompt"
}

refactorctx() {
  local prompt_file="prompts/refactorctx.prompt"
  local global_prompt="$HOME/.config/sonsery/prompts/refactorctx.prompt"

  if [[ ! -f "$prompt_file" ]]; then
    if [[ -f "$global_prompt" ]]; then
      prompt_file="$global_prompt"
    else
      echo "ERROR: prompt file not found at $prompt_file or $global_prompt"
      return 1
    fi
  fi

  powershell.exe -NoProfile -Command "[Console]::InputEncoding=[Console]::OutputEncoding=[System.Text.UTF8Encoding]::new(); Set-Clipboard ([Console]::In.ReadToEnd())" < "$prompt_file"

  echo "OK: copied refactor workflow prompt"
}

debugctx() {
  local prompt_file="prompts/debugctx.prompt"
  local global_prompt="$HOME/.config/sonsery/prompts/debugctx.prompt"

  if [[ ! -f "$prompt_file" ]]; then
    if [[ -f "$global_prompt" ]]; then
      prompt_file="$global_prompt"
    else
      echo "ERROR: prompt file not found at $prompt_file or $global_prompt"
      return 1
    fi
  fi

  powershell.exe -NoProfile -Command "[Console]::InputEncoding=[Console]::OutputEncoding=[System.Text.UTF8Encoding]::new(); Set-Clipboard ([Console]::In.ReadToEnd())" < "$prompt_file"

  echo "OK: copied debug workflow prompt"
}

archctx() {
  local prompt_file="prompts/archctx.prompt"
  local global_prompt="$HOME/.config/sonsery/prompts/archctx.prompt"

  if [[ ! -f "$prompt_file" ]]; then
    if [[ -f "$global_prompt" ]]; then
      prompt_file="$global_prompt"
    else
      echo "ERROR: prompt file not found at $prompt_file or $global_prompt"
      return 1
    fi
  fi

  powershell.exe -NoProfile -Command "[Console]::InputEncoding=[Console]::OutputEncoding=[System.Text.UTF8Encoding]::new(); Set-Clipboard ([Console]::In.ReadToEnd())" < "$prompt_file"

  echo "OK: copied architecture workflow prompt"
}

seccontext() {
  local prompt_file="prompts/seccontext.prompt"
  local global_prompt="$HOME/.config/sonsery/prompts/seccontext.prompt"

  if [[ ! -f "$prompt_file" ]]; then
    if [[ -f "$global_prompt" ]]; then
      prompt_file="$global_prompt"
    else
      echo "ERROR: prompt file not found at $prompt_file or $global_prompt"
      return 1
    fi
  fi

  powershell.exe -NoProfile -Command "[Console]::InputEncoding=[Console]::OutputEncoding=[System.Text.UTF8Encoding]::new(); Set-Clipboard ([Console]::In.ReadToEnd())" < "$prompt_file"

  echo "OK: copied security workflow prompt"
}

agentctx-chatgpt() {
  local prompt_file="prompts/agentctx-chatgpt.prompt"
  local global_prompt="$HOME/.config/sonsery/prompts/agentctx-chatgpt.prompt"

  if [[ ! -f "$prompt_file" ]]; then
    if [[ -f "$global_prompt" ]]; then
      prompt_file="$global_prompt"
    else
      echo "ERROR: prompt file not found at $prompt_file or $global_prompt"
      return 1
    fi
  fi

  powershell.exe -NoProfile -Command "[Console]::InputEncoding=[Console]::OutputEncoding=[System.Text.UTF8Encoding]::new(); Set-Clipboard ([Console]::In.ReadToEnd())" < "$prompt_file"

  echo "OK: copied ChatGPT-optimized workflow prompt"
}
