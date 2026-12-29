type Amount = number;
const count = 2;
const limit = 3;

function identity<T>(value: T) {
	return value;
}

const cast_less = (count as Amount) < limit;
const satisfies_less = (count satisfies Amount) < limit;
const cast_shift = (count as Amount) << limit;
const satisfies_shift = (count satisfies Amount) << limit;
const generic_less = (identity<number>) < limit;
const generic_greater = (identity<number>) > limit;
const generic_greater_equal = (identity<number>) >= limit;
const generic_shift = (identity<number>) >> limit;
const generic_unsigned_shift = (identity<number>) >>> limit;
const cast_less_equal = (count as Amount) <= limit;
const cast_add = (count as Amount) + limit;
const cast_right = count < (limit as Amount);
const cast_nested_shift = (count as Amount) < (limit as Amount) >> 1;
const satisfies_nested_add = count > (limit satisfies Amount) + 1;
const cast_nested_multiply = count + (limit as Amount) * 2;
const generic_cast_right_shift = (count as Amount) << ((limit as NonNullable<Amount>));
const generic_call_left_shift = 1 << ((identity<number>(limit) >> 1));
const separate_elements = [((count as Amount) < 0), limit > (count ?? 100)];
const separate_arguments = Array.of((true && (count as Amount) < 0), 1, limit > (count ?? 100) && 1);
const generic_cast_left_shift = 1 << ((limit as NonNullable<Amount>) - 1);
const generic_cast_member_shift = 1 << ((identity as NonNullable<typeof identity>).length + 1);
const generic_right = count >> (identity<number>);
const generic_equal = (identity<number>) === identity;
const generic_add = (identity<number>) + limit;
const generic_subtract = (identity<number>) - limit;
const generic_multiply = (identity<number>) * limit;
const nested_less = count + (identity<number>) < limit;
const nested_add = count * (identity<number>) + limit;
const unary_greater = typeof (identity<number>) > 'a';
const optional: { identity: typeof identity } | undefined = { identity };
const optional_less = (optional?.identity<number>) < limit;
const optional_add = (optional?.identity<number>) + limit;
const optional_unary_greater = typeof (optional?.identity<number>) > 'a';
const optional_property_less = optional?.identity < limit;

const results = [
	cast_less,
	satisfies_less,
	cast_shift,
	satisfies_shift,
	generic_less,
	generic_greater,
	generic_greater_equal,
	generic_shift,
	generic_unsigned_shift,
	cast_less_equal,
	cast_add,
	cast_right,
	cast_nested_shift,
	satisfies_nested_add,
	cast_nested_multiply,
	generic_cast_right_shift,
	generic_call_left_shift,
	separate_elements,
	separate_arguments,
	generic_cast_left_shift,
	generic_cast_member_shift,
	generic_right,
	generic_equal,
	generic_add,
	generic_subtract,
	generic_multiply,
	nested_less,
	nested_add,
	unary_greater,
	optional_less,
	optional_add,
	optional_unary_greater,
	optional_property_less
];
