package org.esupportail.pay.web.admin;

import org.esupportail.pay.repository.PayTransactionLogFilter;
import org.springframework.web.bind.annotation.ModelAttribute;

public abstract class TransactionFilterController {

    @ModelAttribute("filter")
    public PayTransactionLogFilter transactionFilter() {
        return PayTransactionLogFilter.builder().successfulOnly(true).build();
    }
}
