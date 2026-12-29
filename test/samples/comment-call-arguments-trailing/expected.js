f(
	1
	// 2,
);

g();
h(/* inside */);

new C(
	1
	// trailing
);

k(1 /* stays */);
m(1, /* second */ 2);
import('module' /* c */);

import(
	'module'
	// c
);

import('module', {
	with: {
		// d
		type: 'json'
	}
});

f(/* a */ /* b */);

f(
	// only
);

import(a, /** @type {ImportCallOptions} */ (b));