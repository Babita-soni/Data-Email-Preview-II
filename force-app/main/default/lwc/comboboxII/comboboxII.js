import { LightningElement, wire, api, track } from 'lwc';
import getAllObjects from '@salesforce/apex/ObjectController2.getAllObjects';
import getObjectData from '@salesforce/apex/ObjectController2.getObjectData';

export default class Combobox extends LightningElement {

    selectedOption = '';
    objectOptions = [];
    @track filteredObjects = [];

    fieldPanels = [];
    pathStack = [];

    selectedFields = [];
    currentSelections = [];

    selectedFieldPathString = '';
    generatedQuery = '';

    @track tableData = [];
    @track columnLabels = [];

    openModal = false;
    selectedRecords = [];
    pdfUrl;
    recordId;
    hasPermission = false;

    get isDisabled() {
        return this.currentSelections.length === 0;
    }

    @wire(getAllObjects)
    wiredObjects({ error, data }) {
        if (data) {
            this.objectOptions = data;
            this.filteredObjects = data;
        }
    }

    handleSearchKeyChange(event) {
        const searchKey = event.target.value.toLowerCase();
        if(searchKey == '') {
            this.fieldPanels = [];
        }
        //this.selectedOption = searchKey;
        this.showDropdownList = true;
        this.filteredObjects = searchKey
            ? this.objectOptions.filter(obj =>
                obj.value.toLowerCase().includes(searchKey)
            )
            : [];
    }

    showDropdown() {
        this.showDropdownList = true;
    }

    hideDropdownWithDelay() {
        setTimeout(() => (this.showDropdownList = false), 200);
    }

    selectObject(event) {
        const value = event.target.dataset.id;
        this.selectedOption = value;
        this.fieldPanels = [{ objectApiName: value, objectLabel: value }];
        this.pathStack = [];
        this.selectedFields = [];
        this.currentSelections = [];
        this.generatedQuery = '';
        this.tableData = [];
        this.columnLabels = [];
        this.showDropdownList = false;
    }

    getRelationshipName(fieldApi) {
        if (fieldApi.endsWith('__c')) return fieldApi.replace('__c', '__r');
        if (fieldApi.endsWith('Id')) return fieldApi.replace('Id', '');
        return fieldApi;
    }

    handleFieldSelect(event) {
        const { fieldValue, lookupTo, isLookup, objectApiName } = event.detail;
        const panelIndex = this.fieldPanels.findIndex(
            p => p.objectApiName === objectApiName
        );
        this.pathStack = this.pathStack.slice(0, panelIndex);
        const basePath = [...this.pathStack];
        if (isLookup) {
            const relationshipName = this.getRelationshipName(fieldValue);
            this.pathStack = [...basePath, relationshipName];

            // const exists = this.fieldPanels.some(p => p.objectApiName === lookupTo);

            // if (!exists) {
            //     this.fieldPanels = [
            //         ...this.fieldPanels.slice(0, panelIndex + 1),
            //         { objectApiName: lookupTo, objectLabel: lookupTo }
            //     ];
            // } else {
            //     const idx = this.fieldPanels.findIndex(
            //         p => p.objectApiName === lookupTo
            //     );
            //     this.fieldPanels = this.fieldPanels.slice(0, idx + 1);
            // }
            this.fieldPanels = [
                    ...this.fieldPanels.slice(0, panelIndex + 1),
                    { objectApiName: lookupTo, objectLabel: lookupTo }
                ];
            return;
        }
        const fullPath = panelIndex === 0
            ? fieldValue
            : [...this.pathStack, fieldValue].join('.');

        this.currentSelections = [...this.currentSelections, fullPath];
    }

    handleAddClick() {
        if (this.currentSelections.length === 0) {
            alert('Please select at least one field.');
            return;
        }

        const unique = new Set([...this.selectedFields, ...this.currentSelections]);
        this.selectedFields = [...unique];
        this.currentSelections = [];

        this.selectedFieldPathString = this.selectedFields.join(', ');

        this.loadData();
    }

    loadData() {
        getObjectData({ objectApiName: this.selectedOption, fieldApiNames: this.selectedFields })
            .then(result => {
                this.generatedQuery = result.query;
                let rows = result.records;
                let flattenedRows = [];
                rows.forEach(row => {
                    let flat = {};
                    this.flatten(row, flat, '');
                    flattenedRows.push(flat);
                });

                this.buildTable(flattenedRows);
            })
            .catch(err => console.error(err));
    }

    flatten(value, flat, prefix) {
        if (value === null || value === undefined) return;

        if (typeof value !== 'object') {

            // Skip Id unless user selected it
            if (prefix === 'Id' && !this.selectedFields.includes('Id')) {
                return;
            }

            // Normalize duplicate lookup IDs
            if (prefix.endsWith('Id')) {
                const base = prefix.slice(0, -2);
                const relationshipPath = `${base}.Id`;

                if (this.selectedFields.includes(relationshipPath)) {
                    return;
                }
            }

            if (prefix) flat[prefix] = value;
            return;
        }

        // Handle child relationships
        if (value.records && Array.isArray(value.records)) {
            if (value.records.length > 0) {
                const first = value.records[0];
                Object.keys(first).forEach(k => {
                    if (k === 'attributes') return;
                    const newPrefix = prefix ? `${prefix}.${k}` : k;
                    this.flatten(first[k], flat, newPrefix);
                });
            }
            return;
        }

        // Normal nested fields
        Object.keys(value).forEach(k => {
            if (k === 'attributes') return;
            const newPrefix = prefix ? `${prefix}.${k}` : k;
            this.flatten(value[k], flat, newPrefix);
        });
    }

    cleanLabel(path) {
        const parts = path.split('.');
        if (parts.length === 1) {
            return `${this.selectedOption} ${parts[0]}`;
        }
        return parts.join(' ');
    }

    buildTable(flatRows) {
        this.tableData = [];
        this.columnLabels = [];

        if (!flatRows || flatRows.length === 0) return;

        let cols = new Set();
        flatRows.forEach(row => {
            Object.keys(row).forEach(k => cols.add(k));
        });

        const colArray = Array.from(cols);
        this.columnLabels = colArray.map(c => this.cleanLabel(c));

        this.tableData = flatRows.map((r, index) => {
            return {
                id: index,
                cells: colArray.map(c => r[c] || '')
            };
        });
    }

    get pathItems() {
        return this.fieldPanels.map((p, idx) => ({
            name: p.objectLabel,
            isLast: idx === this.fieldPanels.length - 1
        }));
    }
}
