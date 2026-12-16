import {test} from 'node:test';
import assert from 'node:assert/strict';
import {validAddress} from './index.mjs';
import {address} from '../sdk/index.ts';
test('web crypto and SDK agree, tampering and wrong prefixes fail',async()=>{
 const a=address('a'.repeat(64));
 assert(await validAddress(a));
 for(const x of [a+'0',a.replace('aaaa','abaa'),a.replace('dev','pub'),null,{},''])assert(!await validAddress(x));
});
