package org.esupportail.pay.web.admin;

import org.esupportail.pay.repository.PayTransactionLogFilter;
import org.esupportail.pay.web.RequestBindingAdvice;
import org.junit.Test;
import org.springframework.stereotype.Controller;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.setup.MockMvcBuilders;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.ModelAttribute;

import static org.junit.Assert.*;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;

public class TransactionFilterControllerTest {

    @Controller
    public static class TestController extends TransactionFilterController {
        @GetMapping("/transactions")
        public String list(@ModelAttribute("filter") PayTransactionLogFilter filter) {
            return "list";
        }
    }

    @Test
    public void ignoresHeadersAndKeepsExplicitSearchParameters() throws Exception {
        MockMvc mvc = MockMvcBuilders.standaloneSetup(new TestController())
                .setControllerAdvice(new RequestBindingAdvice()).build();
        for (String mail : new String[]{null, "", "payer@example.org"}) {
            var request = get("/transactions").header("mail", "admin@example.org")
                    .header("successfulOnly", "false");
            if (mail != null) request.param("mail", mail);

            var model = mvc.perform(request).andReturn().getModelAndView().getModel();
            var filter = (PayTransactionLogFilter) model.get("filter");
            assertEquals(mail, filter.getMail());
            assertTrue(filter.getSuccessfulOnly());
        }
    }
}
