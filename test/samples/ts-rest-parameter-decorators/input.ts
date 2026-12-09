class Controller {
	constructor(@Inject(ARGS) ...args: unknown[]) {}
	find(@Param('id') id: string, @Query() ...filters: string[]) {}
	static create(@Optional() @Inject(ITEMS) ...[first, second]: Item[]) {}
	update(@(flags ?? defaults) ...{ length }: Item[]) {}
	remove(...ids: string[]) {}
}
