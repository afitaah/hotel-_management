package request

import "regexp"

var taxPercent = regexp.MustCompile(`^([0-9]{1,2}(\.[0-9]{1,2})?|100(\.0{1,2})?)$`)

func ValidTaxRate(value string) bool { return taxPercent.MatchString(value) }
