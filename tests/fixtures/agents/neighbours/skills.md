<!-- hub:skills v1 -->
### Agent skills

The release workflow publishes this project's agent skills to the skills hub with `octomation/skills-action` (`command: publish`). The hub serves them as a Claude Code plugin marketplace and shows a card per tool.

- Keep the skill in `skills/<tool>/SKILL.md`, extra skills in `skills/<name>/`; `metadata.version` equals the release tag without `v`, and `metadata.tool-version-range` names the tool versions the skill works with.
- Give every skill `metadata.summary`: one line of at most 160 characters for people, next to the description for agents; and `metadata.platforms` (`macos linux windows`, separated by spaces): the tool's platforms for the main skill, the same or fewer for an extra skill.
- Set inputs only when needed: `extra-skills` (names separated by spaces), `platforms`, `embedded: true` with `binary` when the tool installs the skill itself, `mcp: true` when it serves MCP, `guide` (an https page about using it with agents).
- When `publish` is refused because the hub does not admit the name, its message carries the command for an owner of the hub's organization (`PUB_SKILLS`). Once it has run, rerun the failed job.
<!-- /hub:skills -->
