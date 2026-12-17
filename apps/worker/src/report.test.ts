import assert from 'node:assert/strict';
import { test } from 'node:test';
import { listeningPorts, parseUpdates } from './report.js';

test('offene Ports: nur LISTEN und nicht nur auf localhost', () => {
  const tcp = `  sl  local_address rem_address   st tx_queue rx_queue tr tm->when retrnsmt   uid  timeout inode
   0: 00000000:0016 00000000:0000 0A 00000000:00000000 00:00000000 00000000     0        0 1 1 0000000000000000 100 0 0 10 0
   1: 3500007F:0035 00000000:0000 0A 00000000:00000000 00:00000000 00000000   101        0 2 1 0000000000000000 100 0 0 10 5
   2: 0100007F:0BB8 00000000:0000 0A 00000000:00000000 00:00000000 00000000     0        0 3 1 0000000000000000 100 0 0 10 0
   3: 0A00000A:9C40 5DB8D822:01BB 01 00000000:00000000 00:00000000 00000000  1000        0 4 1 0000000000000000 20 4 30 10 -1`;
  const tcp6 = `  sl  local_address                         remote_address                        st
   0: 00000000000000000000000000000000:0016 00000000000000000000000000000000:0000 0A
   1: 00000000000000000000000001000000:1F90 00000000000000000000000000000000:0000 0A`;
  assert.deepEqual(listeningPorts(tcp, tcp6), ['IPv4 22', 'IPv6 22']);
  assert.deepEqual(listeningPorts(null, null), []);
});

test('Ausgabe von apt-check', () => {
  assert.deepEqual(parseUpdates('\n5 updates can be applied immediately.\n2 of these updates are standard security updates.\nTo see these additional updates run: apt list --upgradable\n'), { total: 5, security: 2 });
  assert.deepEqual(parseUpdates('1 update can be applied immediately.\n1 of these updates is a standard security update.\n'), { total: 1, security: 1 });
  assert.deepEqual(parseUpdates('0 updates can be applied immediately.\n'), { total: 0, security: 0 });
  assert.equal(parseUpdates(null), null);
});
