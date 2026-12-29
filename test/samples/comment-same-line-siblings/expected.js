class Foo {
	a() {}

	b() {
		/* in b */
	}
}

function foo() {
	a();

	if (b) {
		/* in if */
	}
}

a();
b(/* argument */ c); /* after b */
d(); // after d