import { runTests } from './suite.mjs';
const result = await runTests();
for (const item of result.results) console.log(`${item.passed ? 'PASS' : 'FAIL'} ${item.name}${item.error ? ': ' + item.error : ''}`);
console.log(`${result.passed}/${result.total} tests passed`);
if (result.failed.length) process.exitCode = 1;
