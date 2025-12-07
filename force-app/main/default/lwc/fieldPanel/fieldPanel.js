import { LightningElement, api, wire, track } from 'lwc';
import getFieldsForObject from '@salesforce/apex/ObjectController2.getFieldsForObject';

export default class FieldPanel extends LightningElement {
    @api objectApiName;
    @api objectLabel;
    @track fieldOptions = [];
    @track searchKey = '';
    @track showParent = true;

    @wire(getFieldsForObject, { objectApiName: '$objectApiName' })
    wiredFields({ error, data }) {
        if (data) {
            this.fieldOptions = data.map(f => ({
                ...f,
                showLookupArrow: f.isLookup && !f.isChild,
                showChildArrow: f.isChild
            }));
        } else if (error) {
            console.error('Error', error);
        }
    }

    get parentButtonClass() {
        return this.showParent ? 'toggle-btn active' : 'toggle-btn';
    }

    get childButtonClass() {
        return !this.showParent ? 'toggle-btn active' : 'toggle-btn';
    }

    get filteredList() {
        let list = this.showParent
            ? this.fieldOptions.filter(f => !f.isChild)
            : this.fieldOptions.filter(f => f.isChild);

        if (this.searchKey) {
            const key = this.searchKey.toLowerCase();
            list = list.filter(f => f.label.toLowerCase().includes(key));
        }
        return list;
    }

    handleSearchChange(event) {
        this.searchKey = event.target.value;
    }

    toggleParent() {
        this.showParent = true;
    }

    toggleChild() {
        this.showParent = false;
    }

    handleFieldClick(event) {
        const fieldValue = event.currentTarget.dataset.value;
        const lookupTo = event.currentTarget.dataset.lookupTo;
        const isLookup = event.currentTarget.dataset.isLookup === 'true';
        const isChild = event.currentTarget.dataset.isChild === 'true';
        this.dispatchEvent(new CustomEvent('fieldselect', {
            detail: {
                fieldValue,
                lookupTo,
                isLookup: isLookup || isChild,
                objectApiName: this.objectApiName
            },
            bubbles: true,
            composed: true
        }));
    }

}