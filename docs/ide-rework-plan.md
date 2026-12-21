# IDE rework plan (for later)

`src/components/EduStudioIDE.jsx` is ~3,950 lines: one component holds the mode switcher, problem
types, runner, mentor chat, console and layout, styled almost entirely with inline `theme.*` styles.
Nothing here is done yet; this is the order to do it in.

## Problems seen
- Problem text arrived as raw markdown/LaTeX (`` `get_dimensions(df)` ``, `$\text{DataFrame}$`) in
  three places (header banner, bar, math mode). Fixed for now by rendering with `MdInline`.
- Toolbar (Hide mentor / Kit tools / exercises) used the display mono font and could not wrap.
- Panels use fixed pixel widths and `minWidth` values, so narrow windows push the mentor off screen.
- Inline styles cannot follow the grade/theme tokens in `lab.css`; two styling systems side by side.
- The Linux penguin watermark sits behind the editor and competes with code.
- Console/inspector, test assertions and run buttons are three stacked bars with no clear hierarchy.

## Plan
1. **Split the file** (no behaviour change): `ide/LeftTree`, `ide/ProblemBar`, `ide/Editor`,
   `ide/RunBar`, `ide/Console`, `ide/Mentor`, `ide/problems/<type>.jsx`, `ide/useIdeState.js`
   (activeState, chat, XP). Move the built-in sample problems (lines ~90-500) into data files.
2. **Move styling to `lab.css`** with `.ide-*` classes on the shared tokens; delete `theme.js`
   usage from the IDE last. Light, dark and Commissar skins then work without per-colour code.
3. **Responsive layout**: CSS grid with `minmax(0, 1fr)`; mentor becomes a drawer under ~1100px;
   file tree collapses to an icon rail; the splitter state is stored per user.
4. **Single toolbar**: file tabs left, XP/tier chip, one overflow menu for Mentor, Kit tools,
   exercises. Run Code / Run Test Suite stay beside the editor.
5. **Problem rendering**: one `<Prompt>` component (markdown + KaTeX) used everywhere; verify the
   server never sends half-escaped LaTeX (`$\text{...}$` inside backticks).
6. **Editor**: swap the textarea for CodeMirror 6 (Python, Pyodide completions, line numbers,
   theme from tokens); drop or fade the penguin watermark.
7. **Run results**: tests as a per-assertion list (pass/fail, expected vs got) instead of a log
   line; grade colour from `src/lib/gradeColor.js` on the pass rate.
8. **Mentor**: keep Socratic rules; add "ask about this line" from the editor selection.
9. **Tests**: add Vitest/RTL smoke tests per extracted component; keep `unittest` for the server.

## Order and size
Steps 1-2 first (largest, risk of regressions, do in small PRs), then 3-5 (visible wins), then 6-7.
