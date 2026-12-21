# Contributing

Thank you for helping. BlueMolPlot is a vibe-coded project: most of its code was written by an AI assistant from its
author's instructions, and changes are welcome in the same way as in any other project.

- **Problems**: open an issue with what you did, what you expected and what happened; attach the data file if you
  can (or a small one that shows the problem) and, for the desktop app, its log file (see docs/installation.md).
- **Results that look wrong** (a fit, a test, a p value): please include the same analysis done with another
  program (Origin, R, SciPy…), so that it can be added to the tests.
- **Code**: keep to plain JavaScript in `src/` (no frameworks, no dependencies at run time), add a test in `tests/`,
  and run `for t in tests/test_*.js; do node "$t"; done`, `node tests/browser_test.js` and
  `node tests/browser_more.js` before sending a pull request. Text in the interface is plain, short English.
