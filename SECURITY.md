# Security

BlueMolPlot opens files you choose: projects (`.bplot`) and data files. A project from someone else is data only — it
cannot run code: formulas are evaluated by BlueMolPlot's own interpreter (no `eval`), and names, titles and results are
always shown as text, never as HTML. The desktop app reads and writes only files you opened or saved in the session,
opens web links in your browser, and installs updates only when their signature matches BlueMolPlot's key.

Please report a security problem privately through GitHub's "Report a vulnerability" (Security tab of the repository)
rather than in a public issue.
