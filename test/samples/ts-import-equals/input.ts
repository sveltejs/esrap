import a = require('a');
import b = a.b;
export import c = require('c');
export import d = a.b.c;

namespace Foo {
	export import e = a.e;
}
