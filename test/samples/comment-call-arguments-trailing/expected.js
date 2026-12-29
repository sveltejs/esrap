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

f(a, /** @type {A} */ (b));
f(a, /* first */ /** @type {A} */ (b), c);
import(a, /** @type {ImportCallOptions} */ (b));
f(a, /** @type {A} */ (b).c);
f(/** @type {A} */ (b)(c), /** @type {A} */ (b.c), d);
f(/** @type {A} */ (b.c), /** @type {A} */ (/** @type {B} */ (b.c)));