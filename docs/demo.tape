# VHS script for the README demo GIF. Install vhs (https://github.com/charmbracelet/vhs), then:
#   vhs docs/demo.tape
# The extension itself is easiest to record with any screen recorder while running
# demo mode (side panel -> Mode: Demo -> Start demo).
Output docs/demo.gif
Set FontSize 15
Set Width 1200
Set Height 760
Set Theme "Catppuccin Latte"
Type "npx interview-copilot --demo"
Enter
Sleep 4s
Type "npx interview-copilot examples/stakeholder-interview.vtt --template stakeholder -f md | head -20"
Enter
Sleep 4s
