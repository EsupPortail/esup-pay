package org.esupportail.pay.web;

import org.springframework.web.bind.annotation.ControllerAdvice;
import org.springframework.web.bind.annotation.InitBinder;
import org.springframework.web.servlet.support.ExtendedServletRequestDataBinder;

@ControllerAdvice
public class RequestBindingAdvice {

    @InitBinder
    public void excludeRequestHeaders(ExtendedServletRequestDataBinder binder) {
        // Shibboleth headers such as "mail" and "title" can match form fields.
        binder.setHeaderPredicate(name -> false);
    }
}
