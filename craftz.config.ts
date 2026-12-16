/** @prose
 * # Departures
 *
 * Where this repository departs from craftz's rules, as `craftz rules holds` says.
 */
export default {
  codeHealth: {
    complexity: { target: 20, over: { 20: 0 } },
    functionLoc: { target: 50, over: { 50: 11, 100: 1 } },
    depth: { target: 4, over: { 4: 0 } },
    params: { target: 4, over: { 4: 4 } },
    fileLoc: { target: 300, over: { 300: 7 } },
    cycleImports: { target: 0, over: { 0: 0 } },
    fileImports: { target: 10, over: { 10: 4, 20: 2 } },
  },
};
