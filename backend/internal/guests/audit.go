package guests

import "strings"

func guestFieldChanged(before, after string) bool {
	return strings.TrimSpace(before) != strings.TrimSpace(after)
}

func guestChangedFields(
	beforeName, beforePhone, beforeEmail, beforeNationality, beforeIDType, beforeIDNumber string,
	name, phone, email, nationality, idType, idNumber string,
) []string {
	var changed []string
	if guestFieldChanged(beforeName, name) {
		changed = append(changed, "name")
	}
	if guestFieldChanged(beforePhone, phone) {
		changed = append(changed, "phone")
	}
	if guestFieldChanged(beforeEmail, email) {
		changed = append(changed, "email")
	}
	if guestFieldChanged(beforeNationality, nationality) {
		changed = append(changed, "nationality")
	}
	if guestFieldChanged(beforeIDType, idType) {
		changed = append(changed, "id_type")
	}
	if guestFieldChanged(beforeIDNumber, idNumber) {
		changed = append(changed, "id_number")
	}
	return changed
}

func guestAuditSnapshot(hotelID, name, phone, email, nationality, idType, idNumber string) map[string]any {
	return map[string]any{
		"hotel_id":    hotelID,
		"name":        name,
		"nationality": nationality,
		"id_type":     idType,
		// Sensitive values are masked before audit persistence/response.
		"phone":     redactGuestSecret(phone),
		"email":     redactGuestSecret(email),
		"id_number": redactGuestSecret(idNumber),
	}
}

func redactGuestSecret(v string) string {
	if strings.TrimSpace(v) == "" {
		return ""
	}
	return "[redacted]"
}

func guestCreatedFields(name, phone, email, nationality, idType, idNumber string) []string {
	changed := []string{"name"}
	if strings.TrimSpace(phone) != "" {
		changed = append(changed, "phone")
	}
	if strings.TrimSpace(email) != "" {
		changed = append(changed, "email")
	}
	if strings.TrimSpace(nationality) != "" {
		changed = append(changed, "nationality")
	}
	if strings.TrimSpace(idType) != "" {
		changed = append(changed, "id_type")
	}
	if strings.TrimSpace(idNumber) != "" {
		changed = append(changed, "id_number")
	}
	return changed
}
