/**
 * Pure helpers mirroring n8n workflow logic for HubSpot safe upsert (contacts 2026-03).
 * Search/selection functions are embedded in Nodes 34/22; the contact ID check is
 * also used after create/update. The local workflow spec checks the embedded functions.
 */
const { normalizeToE164, isValidE164Display, isValidEmail, isPlaceholderIdentity } = require('./n8n_node2_js_cleaning');

function gateHubSpotUpsertKey(cleaningJson) {
  const j = cleaningJson || {};
  const phoneOk = j.phoneIsValidE164 === true && isValidE164Display(j.normalizedPhone);
  const emailOk = j.emailIsValid === true && isValidEmail(j.email);
  if (!phoneOk && !emailOk) return { crmSkipped: true, skipReason: 'missing_valid_upsert_key' };
  const property = phoneOk ? 'phone' : 'email';
  const value = phoneOk ? j.normalizedPhone : j.email;
  return {
    crmSkipped: false,
    hubspotSearchProperty: property,
    hubspotSearchValue: value,
    hubspotSearchBody: buildHubSpotSearchFilterBody(property, value, emailOk ? j.email : null),
  };
}

function buildHubSpotSearchFilterBody(searchProperty, searchValue, email) {
  const group = (propertyName, value) => ({ filters: [{ propertyName, operator: 'EQ', value }] });
  const filterValue = searchProperty === 'phone' && !isValidE164Display(searchValue) ? '' : searchValue;
  const filterGroups = [group(searchProperty, filterValue)];
  if (searchProperty === 'phone' && email) filterGroups.push(group('email', email));
  return { filterGroups, properties: ['phone', 'email', 'hs_object_id'], limit: 2 };
}

function successfulHubSpotResponse(value, statusCode) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return false;
  const { errors } = value;
  if (errors != null && (typeof errors !== 'object' || Object.keys(errors).length > 0)) return false;
  return !value.error && !value.category && !value.subCategory && (!Object.hasOwn(value, 'success') || value.success === true) &&
    (!Object.hasOwn(value, 'statusCode') || value.statusCode === statusCode) &&
    (!Object.hasOwn(value, 'status') || value.status === 'success' || value.status === statusCode);
}

function readHubSpotContactId(contact, statusCode = 200) {
  function positiveId(value) {
    if (typeof value === 'number' && Number.isSafeInteger(value) && value > 0) return String(value);
    return typeof value === 'string' && /^[1-9]\d*$/.test(value) ? value : null;
  }
  if (!successfulHubSpotResponse(contact, statusCode) || (Object.hasOwn(contact, 'archived') && contact.archived !== false)) return null;
  if (['body', 'results', 'total', 'paging'].some(key => Object.hasOwn(contact, key))) return null;
  const id = positiveId(contact.id);
  const props = contact.properties;
  if (Object.hasOwn(contact, 'properties') && (!props || typeof props !== 'object' || Array.isArray(props))) return null;
  if (props && Object.hasOwn(props, 'hs_object_id') && positiveId(props.hs_object_id) !== id) return null;
  return id;
}

// A returned property can contradict the submitted key even on a successful HTTP response.
// A successful write may omit optional properties. A search must positively match at least one.
function matchingContactKeys(properties, cleaning, submittedKeys = []) {
  const matched = [];
  for (const [name, requested, verified] of [
    ['phone', cleaning.normalizedPhone, cleaning.phoneIsValidE164],
    ['email', cleaning.email, cleaning.emailIsValid],
  ]) {
    if (verified !== true || !Object.hasOwn(properties, name)) continue;
    const stored = properties[name];
    if (!submittedKeys.includes(name) && (stored == null || stored === '')) continue;
    if (typeof stored !== 'string' || !stored.trim()) return null;
    const equivalent = name === 'phone' ? normalizeToE164(stored) === requested :
      stored.trim().toLowerCase() === requested.toLowerCase();
    if (!equivalent) return null;
    matched.push(name);
  }
  return matched;
}

function acknowledgedContactId(raw, cleaning, statusCode, submittedKeys = ['phone', 'email']) {
  if (!successfulHubSpotResponse(raw, statusCode) || (cleaning.phoneIsValidE164 !== true && cleaning.emailIsValid !== true)) return null;
  const wrapped = Object.hasOwn(raw, 'body');
  if (wrapped && ['id', 'properties', 'archived', 'total', 'results', 'paging'].some(key => Object.hasOwn(raw, key))) return null;
  const contact = wrapped ? raw.body : raw;
  const id = readHubSpotContactId(contact, statusCode);
  return id && matchingContactKeys(contact.properties || {}, cleaning, submittedKeys) ? id : null;
}

function routeHubSpotContactSearch(raw, key) {
  const skip = {
    contactExistsRoute: 'skip', hsContactId: null, crmSkipped: true, skipReason: 'ambiguous_or_invalid_contact_search',
  };
  const isObject = value => value !== null && typeof value === 'object' && !Array.isArray(value);
  if (!successfulHubSpotResponse(raw, 200)) return skip;
  const groups = key?.hubspotSearchBody?.filterGroups;
  if (key?.hubspotProceed !== true || key.crmSkipped !== false || !Array.isArray(groups) || !groups.length) return skip;
  const wrapped = Object.hasOwn(raw, 'body');
  if (wrapped && ['total', 'results', 'paging'].some(field => Object.hasOwn(raw, field))) return skip;
  const body = wrapped ? raw.body : raw;
  if (!successfulHubSpotResponse(body, 200)) return skip;
  const { total, results, paging } = body;
  if (paging != null && (!isObject(paging) || Object.keys(paging).length > 0)) return skip;
  if (!Array.isArray(results) || results.length !== total) return skip;
  if (total === 0) {
    // Search is eventually consistent. Only primary email has a CRM uniqueness constraint.
    // A call-ID lock cannot serialize different calls which supply the same phone.
    if (key.phoneIsValidE164 === true) return { ...skip, skipReason: 'phone_creation_uniqueness_unverified' };
    if (key.hubspotSearchProperty !== 'email' || key.emailIsValid !== true || !isValidEmail(key.email)) return skip;
    return { total, results, contactExistsRoute: 'create', hsContactId: null };
  }
  if (total !== 1) return skip;

  const contact = results[0];
  const id = readHubSpotContactId(contact);
  if (!id || !isObject(contact.properties)) return skip;
  const matchedKeys = matchingContactKeys(contact.properties, key);
  return matchedKeys?.length ? { total, results, contactExistsRoute: 'update', hsContactId: id, matchedKeys } : skip;
}

function hasCompleteWritableName(first, last) {
  return !isPlaceholderIdentity(first, last);
}

/** PATCH properties for existing contact — never Unknown/Customer or partial names. */
function buildHubSpotUpdateProperties(cleaningJson, matchedKeys) {
  const j = cleaningJson || {};
  const props = {};
  if (j.phoneIsValidE164 === true && (!matchedKeys || matchedKeys.includes('phone'))) props.phone = j.normalizedPhone;
  if (j.emailIsValid === true && (!matchedKeys || matchedKeys.includes('email'))) props.email = j.email;
  if (j.shouldWriteNameToHubSpot === true && hasCompleteWritableName(j.firstName, j.lastName)) {
    props.firstname = j.firstName;
    props.lastname = j.lastName;
  }
  return { properties: props };
}

/**
 * Node 22 controls creation eligibility. Names still require explicit authorization.
 */
function buildHubSpotCreateProperties(cleaningJson) {
  const j = cleaningJson || {};
  const props = { lifecyclestage: 'lead' };
  if (j.phoneIsValidE164 === true) props.phone = j.normalizedPhone;
  if (j.emailIsValid === true) props.email = j.email;
  if (j.shouldWriteNameToHubSpot === true && hasCompleteWritableName(j.firstName, j.lastName)) {
    props.firstname = j.firstName;
    props.lastname = j.lastName;
  }
  return { properties: props };
}

module.exports = {
  gateHubSpotUpsertKey,
  buildHubSpotSearchFilterBody,
  successfulHubSpotResponse,
  readHubSpotContactId,
  matchingContactKeys,
  acknowledgedContactId,
  routeHubSpotContactSearch,
  hasCompleteWritableName,
  buildHubSpotUpdateProperties,
  buildHubSpotCreateProperties,
};
