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
