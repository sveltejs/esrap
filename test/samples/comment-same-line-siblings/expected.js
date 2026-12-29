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

class Bar {
	a = 1;

	b() {
		/* in b */
	}
}

class Baz {
	a = () => {
		/* in a */
	};

	b = 1; /* after b */
}

class Qux {
	a = b(); // next to b
	c = 1; /* before semicolon */ /* after c */
	d = 2;
}