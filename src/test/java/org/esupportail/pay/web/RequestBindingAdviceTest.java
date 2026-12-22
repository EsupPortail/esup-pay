package org.esupportail.pay.web;

import org.esupportail.pay.domain.PayEvtMontant;
import org.junit.Test;
import org.springframework.stereotype.Controller;
import org.springframework.test.web.servlet.setup.MockMvcBuilders;
import org.springframework.ui.Model;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestHeader;

import static org.junit.Assert.assertEquals;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;

public class RequestBindingAdviceTest {

    @Controller
    public static class FormController {
        @PostMapping("/amount")
        public String save(PayEvtMontant amount, @RequestHeader("title") String title, Model model) {
            model.addAttribute("explicitTitle", title);
            return "saved";
        }
    }

    @Test
    public void excludesHeadersFromFormBindingButAllowsExplicitHeaders() throws Exception {
        var mvc = MockMvcBuilders.standaloneSetup(new FormController())
                .setControllerAdvice(new RequestBindingAdvice()).build();
        var result = mvc.perform(post("/amount")
                .header("title", "Professor")
                .header("description", "Staff")
                .header("id", "42")
                .param("urlId", "registration")).andReturn();

        var model = result.getModelAndView().getModel();
        var amount = (PayEvtMontant) model.get("payEvtMontant");
        assertEquals(new PayEvtMontant().getId(), amount.getId());
        assertEquals("registration", amount.getUrlId());
        assertEquals("Professor", model.get("explicitTitle"));
    }
}
