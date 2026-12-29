const list = (
	<ul>
		{/* items go here */}
		{items}
		{/* nothing after this */}
	</ul>
);

function Count() {
	const count = 1;
	return <b>{count /* in braces */}</b>;
}

const comments = (
	<>
		{
			a // line
		}
		{
			b
			// own line
			/* another */
		}
		<i title={c /* in attribute */} {...d /* in spread */}>
			{/* before */ e /* one */ /* two */}
		</i>
	</>
);
