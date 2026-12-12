// Starts the site on invented test data so the page can be looked at without internet.
// Every result is labeled as a demonstration. Not for real use.
import { createServer } from 'node:http';
import { createApp } from '../server.js';
import { makeStubHttp } from '../testdata/fixtures.js';

const config = { llm: null };
const llm = {
  async summarize() {
    return {
      answer: 'The retrieved review reports a pooled risk ratio of 0.85 for widgetol, and one trial found events in 8% of the widgetol group.',
      contrary_found: false,
      limitations: ['These are invented test records.'],
      findings: [
        { record_id: 'pmid:1001', text: 'A review of 12 trials reported a pooled risk ratio of 0.85.', quote: 'Across 12 trials with 3,400 participants the pooled risk ratio was 0.85' },
        { record_id: 'pmid:1002', text: 'A trial found outcome events in 8% of the widgetol group and 11% of controls.', quote: 'outcome events occurred in 8% of the widgetol group and 11% of the control group' },
      ],
    };
  },
};
const port = Number(process.env.PORT) || 3100;
const server = createServer(createApp({ config, deps: { http: makeStubHttp(), config, llm, demo: true }, limits: { maxPerWindow: 1000 } }));
server.listen(port, '127.0.0.1', () => console.log(`Demo (invented data) at http://127.0.0.1:${port}`));
