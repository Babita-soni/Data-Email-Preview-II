
public with sharing class ObjectController2 {

    @AuraEnabled(cacheable=true)
    public static List<ObjectOption> getAllObjects() {
        List<ObjectOption> objectOptions = new List<ObjectOption>();
        for (Schema.SObjectType s : Schema.getGlobalDescribe().values()) {
            Schema.DescribeSObjectResult objDescribe = s.getDescribe();
            if (objDescribe.isQueryable()) {
                objectOptions.add(new ObjectOption(objDescribe.getName(), objDescribe.getLabel(), false));
            }
        }
        return objectOptions;
    }

    @AuraEnabled(cacheable=true)
    public static List<ObjectOption> getFieldsForObject(String objectApiName) {
        List<ObjectOption> fieldOptions = new List<ObjectOption>();

        if (String.isBlank(objectApiName)) return fieldOptions;

        Schema.SObjectType sObjectType = Schema.getGlobalDescribe().get(objectApiName);
        if (sObjectType == null) return fieldOptions;

        Map<String, Schema.SObjectField> fieldMap = sObjectType.getDescribe().fields.getMap();
        // Normal + Lookup
        for (Schema.SObjectField field : fieldMap.values()) {
            Schema.DescribeFieldResult f = field.getDescribe();
            if (!f.isAccessible() || f.isCalculated()) continue;
            if (f.getType() == Schema.DisplayType.REFERENCE) {
                for (Schema.SObjectType refObj : f.getReferenceTo()) {
                    String parentApiName = refObj.getDescribe().getName();
                    fieldOptions.add(new ObjectOption(
                        f.getName(),
                        f.getLabel(),
                        true,       // isLookup
                        parentApiName
                    ));
                }
            } else {
                fieldOptions.add(new ObjectOption(
                    f.getName(),
                    f.getLabel(),
                    false
                ));
            }
        }
        // Child
        List<Schema.ChildRelationship> children = sObjectType.getDescribe().getChildRelationships();
        Set<String> added = new Set<String>();
        for (Schema.ChildRelationship cr : children) {
            String relName = cr.getRelationshipName();
            if (String.isBlank(relName)) continue;
            if (added.contains(relName)) continue;
            added.add(relName);
            String childObject = cr.getChildSObject().getDescribe().getName();
            String childLabel = cr.getChildSObject().getDescribe().getLabel();
            ObjectOption oo = new ObjectOption(
                relName,
                childLabel,
                true,    
                childObject
            );
            oo.isChild = true;
            oo.relationshipName = relName;
            fieldOptions.add(oo);
        }
        return fieldOptions;
    }

    @AuraEnabled(cacheable=true)
    public static QueryResponse getObjectData(String objectApiName, List<String> fieldApiNames) {
        if (String.isBlank(objectApiName) || fieldApiNames.isEmpty()) {
            return new QueryResponse('', new List<SObject>());
        }

        String query = buildDynamicQuery(objectApiName, fieldApiNames);
        System.debug(query);

        List<SObject> rows = Database.query(query);

        return new QueryResponse(query, rows);
    }


    private static String buildDynamicQuery(String rootObject, List<String> fieldPaths) {
        Map<String, Object> tree = new Map<String, Object>();
        for (String path : fieldPaths) {
            List<String> parts = path.split('\\.');
            Map<String, Object> current = tree;
            for (String part : parts) {
                if (!current.containsKey(part)) {
                    current.put(part, new Map<String, Object>());
                }
                current = (Map<String, Object>) current.get(part);
            }
        }
        String selectClause = buildSelectClause(rootObject, tree, 1);
        return 'SELECT ' + selectClause + ' FROM ' + rootObject + ' LIMIT 50';
    }


    private static String buildSelectClause(String objectName, Map<String, Object> tree, Integer depth) {
        if (depth > 5) return '';
        Schema.DescribeSObjectResult describe = Schema.getGlobalDescribe().get(objectName).getDescribe();
        Map<String, Schema.SObjectField> fieldMap = describe.fields.getMap();
        List<Schema.ChildRelationship> childRels = describe.getChildRelationships();
        List<String> selectParts = new List<String>();
        for (String key : tree.keySet()) {
            Map<String, Object> childNode = (Map<String, Object>) tree.get(key);
            if (fieldMap.containsKey(key)) {
                selectParts.add(key);
                continue;
            }
            String lookupField = null;
            // custom lookup
            if (fieldMap.containsKey(key.replace('__r', '__c'))) {
                lookupField = key.replace('__r', '__c');
            }
            // standard
            else if (fieldMap.containsKey(key + 'Id')) {
                lookupField = key + 'Id';
            }

            if (lookupField != null) {
                Schema.DescribeFieldResult fd = fieldMap.get(lookupField).getDescribe();
                String parentObject = fd.getReferenceTo()[0].getDescribe().getName();
                String nested = buildSelectClause(parentObject, childNode, depth + 1);
                if (String.isNotBlank(nested)) {
                    for (String n : nested.split(',')) {
                        selectParts.add(key + '.' + n.trim());
                    }
                } else {
                    selectParts.add(key);
                }
                continue;
            }
            for (Schema.ChildRelationship cr : childRels) {
                if (cr.getRelationshipName() == key) {
                    String childObject = cr.getChildSObject().getDescribe().getName();
                    String nested = buildSelectClause(childObject, childNode, depth + 1);
                    selectParts.add('(SELECT ' + nested + ' FROM ' + key + ')');
                }
            }
        }
        return String.join(selectParts, ', ');
    }


    private static String getLookupTarget(String objectName, String relationName) {
        Schema.SObjectType type = Schema.getGlobalDescribe().get(objectName);
        Schema.DescribeSObjectResult describe = type.getDescribe();
        Map<String, Schema.SObjectField> fields = describe.fields.getMap();
        // Custom lookup
        if (fields.containsKey(relationName.replace('__r', '__c'))) {
            return fields.get(relationName.replace('__r', '__c'))
                        .getDescribe()
                        .getReferenceTo()[0]
                        .getDescribe()
                        .getName();
        }

        // Standard lookup
        if (fields.containsKey(relationName + 'Id')) {
            return fields.get(relationName + 'Id')
                        .getDescribe()
                        .getReferenceTo()[0]
                        .getDescribe()
                        .getName();
        }
        return relationName;
    }

    
    // Wrapper class
    public class ObjectOption {
        @AuraEnabled public String label;
        @AuraEnabled public Boolean isLookup;
        @AuraEnabled public String value;
        @AuraEnabled public String lookupTo;
        @AuraEnabled public Boolean isChild;
        @AuraEnabled public String relationshipName;

        public ObjectOption(String value, String label, Boolean isLookup) {
            this.value = value;
            this.label = label;
            this.isLookup = isLookup;
            this.isChild = false;
        }

        public ObjectOption(String value, String label, Boolean isLookup, String lookupTo) {
            this.value = value;
            this.label = label;
            this.isLookup = isLookup;
            this.lookupTo = lookupTo;
            this.isChild = false;
        }
    }

    public class QueryResponse {
        @AuraEnabled public String query;
        @AuraEnabled public List<SObject> records;

        public QueryResponse(String q, List<SObject> r) {
            query = q;
            records = r;
        }
    }

}
